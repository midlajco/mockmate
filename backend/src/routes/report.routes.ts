import { Router, type NextFunction, type Response } from 'express';
import mongoose from 'mongoose';
import {
  type AuthenticatedRequest,
  requireAuthenticatedStudent,
  requireDatabaseConnected,
} from '../middleware/auth.middleware.js';
import { getEnv } from '../config/env.js';
import { Answer, Report, type IAnswer, type IReport } from '../models/index.js';
import { HttpError } from '../services/auth.service.js';
import { generateReportPdfBuffer } from '../services/pdf-report.service.js';
import { getPrivateObject } from '../services/storage.service.js';

export function createReportRouter(): Router {
  const router = Router();

  router.use(requireDatabaseConnected, requireAuthenticatedStudent);

  router.get('/', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const student = req.auth!.student;
      const reports = await Report.find({ studentId: student._id })
        .sort({ createdAt: -1 })
        .lean();

      res.status(200).json({
        reports: reports.map((r) => ({
          id: String(r._id),
          assessmentId: String(r.assessmentId),
          sprintTitle: r.sprintTitleSnapshot,
          cycleNumber: r.cycleNumber,
          attemptNumber: r.attemptNumber,
          preliminaryResult: r.preliminaryResult,
          preliminaryDisclosure: r.preliminaryDisclosure,
          overallSummary: r.overallSummary,
          hasPdf: Boolean(r.pdfR2Key),
          createdAt: r.createdAt.toISOString(),
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  router.get(
    '/:reportId',
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const { reportId } = req.params;
        if (!mongoose.isValidObjectId(reportId)) {
          throw new HttpError(400, 'Invalid report identifier.', 'INVALID_REPORT_ID');
        }

        const student = req.auth!.student;
        // Strict backend ownership enforcement: query scoped to authenticated studentId
        const report = await Report.findOne({
          _id: reportId,
          studentId: student._id,
        }).lean();

        if (!report) {
          throw new HttpError(404, 'Report not found.', 'REPORT_NOT_FOUND');
        }

        const answers = await Answer.find({
          assessmentId: report.assessmentId,
          studentId: student._id,
        })
          .sort({ sequenceNumber: 1 })
          .lean();

        res.status(200).json({
          report: {
            id: String(report._id),
            assessmentId: String(report.assessmentId),
            bridgeonId: report.bridgeonIdSnapshot,
            studentName: report.studentNameSnapshot,
            grade: report.gradeSnapshot,
            sprintTitle: report.sprintTitleSnapshot,
            cycleNumber: report.cycleNumber,
            attemptNumber: report.attemptNumber,
            preliminaryResult: report.preliminaryResult,
            preliminaryDisclosure: report.preliminaryDisclosure,
            theoryResults: report.theoryResults,
            practicalResults: report.practicalResults,
            topicRatings: report.topicRatings,
            weightingAndThreshold: report.weightingAndThreshold,
            overallSummary: report.overallSummary,
            evaluationReasoning: report.evaluationReasoning,
            strengths: report.strengths,
            weaknesses: report.weaknesses,
            revisionRecommendations: report.revisionRecommendations,
            assumptionsAndLimitations: report.assumptionsAndLimitations,
            hasPdf: Boolean(report.pdfR2Key),
            createdAt: report.createdAt.toISOString(),
          },
          transcripts: answers.map((a) => ({
            id: String(a._id),
            stage: a.stage,
            sequenceNumber: a.sequenceNumber,
            isFollowUp: a.isFollowUp,
            questionText: a.questionText,
            transcriptText: a.transcriptText,
            inputMode: a.inputMode,
            savedAt: a.savedAt.toISOString(),
          })),
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/:reportId/pdf',
    async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
      try {
        const reportId = String(req.params.reportId);
        if (!mongoose.isValidObjectId(reportId)) {
          throw new HttpError(400, 'Invalid report identifier.', 'INVALID_REPORT_ID');
        }

        const student = req.auth!.student;
        // Strict ownership check before accessing private R2/local PDF
        const report = await Report.findOne({
          _id: reportId,
          studentId: student._id,
        }).lean();

        if (!report) {
          throw new HttpError(404, 'Report not found.', 'REPORT_NOT_FOUND');
        }

        if (!report.pdfR2Key) {
          throw new HttpError(
            404,
            'PDF report is not available for this assessment yet.',
            'PDF_NOT_READY'
          );
        }

        let pdfBuffer: Buffer;
        try {
          pdfBuffer = await getPrivateObject(report.pdfR2Key);
        } catch (err) {
          const env = getEnv();
          const isMissingLocalFile =
            env.STORAGE_PROVIDER === 'local' &&
            err instanceof Error &&
            'code' in err &&
            (err as NodeJS.ErrnoException).code === 'ENOENT';

          if (!isMissingLocalFile) {
            throw err;
          }

          // Ephemeral serverless filesystems (/tmp) do not persist across instances; regenerate deterministically from MongoDB.
          const answers = await Answer.find({
            assessmentId: report.assessmentId,
            studentId: student._id,
          })
            .sort({ sequenceNumber: 1 })
            .lean();

          pdfBuffer = await generateReportPdfBuffer(
            report as unknown as IReport,
            answers as unknown as IAnswer[]
          );
        }
        const safeId = report.bridgeonIdSnapshot.replace(/[^A-Za-z0-9_-]/g, '');
        const filename = `MockMate-Report-${safeId}-C${report.cycleNumber}-A${report.attemptNumber}.pdf`;

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        res.setHeader('Content-Length', String(pdfBuffer.length));
        res.status(200).send(pdfBuffer);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}

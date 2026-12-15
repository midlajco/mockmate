import PDFDocument from 'pdfkit';
import type { IAnswer, IReport } from '../models/index.js';

function ensureSpace(doc: PDFKit.PDFDocument, neededPoints: number): void {
  if (doc.y + neededPoints > doc.page.height - 60) {
    doc.addPage();
  }
}

function writeSectionHeading(doc: PDFKit.PDFDocument, title: string): void {
  ensureSpace(doc, 40);
  doc.moveDown(0.6);
  doc
    .font('Helvetica-Bold')
    .fontSize(12)
    .fillColor('#1e1b4b')
    .text(title);
  doc
    .moveTo(doc.page.margins.left, doc.y + 2)
    .lineTo(doc.page.width - doc.page.margins.right, doc.y + 2)
    .strokeColor('#cbd5e1')
    .lineWidth(0.75)
    .stroke();
  doc.moveDown(0.5);
  doc.font('Helvetica').fontSize(10).fillColor('#0f172a');
}

function writeBulletList(doc: PDFKit.PDFDocument, items: string[], emptyText = 'None'): void {
  if (items.length === 0) {
    doc.font('Helvetica-Oblique').fontSize(9.5).fillColor('#64748b').text(emptyText);
    doc.font('Helvetica').fontSize(10).fillColor('#0f172a');
    return;
  }
  for (const item of items) {
    ensureSpace(doc, 22);
    doc.font('Helvetica').fontSize(9.5).fillColor('#1e293b').text(`• ${item}`, {
      indent: 8,
    });
  }
}

export async function generateReportPdfBuffer(
  report: IReport,
  answers: IAnswer[]
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 48,
      info: {
        Title: `MockMate Report — ${report.bridgeonIdSnapshot} (${report.sprintTitleSnapshot})`,
        Author: 'MockMate — Bridgeon Skillversity',
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', (err) => reject(err));

    // Title Header
    doc
      .font('Helvetica-Bold')
      .fontSize(18)
      .fillColor('#312e81')
      .text('MockMate Assessment Report');
    doc
      .font('Helvetica')
      .fontSize(10)
      .fillColor('#475569')
      .text('Bridgeon Skillversity · Preliminary AI Technical Assessment');
    doc.moveDown(0.8);

    // Preliminary AI Disclosure Box
    const boxTop = doc.y;
    doc
      .rect(
        doc.page.margins.left,
        boxTop,
        doc.page.width - doc.page.margins.left - doc.page.margins.right,
        42
      )
      .fillAndStroke('#fffbeb', '#fde68a');
    doc
      .font('Helvetica-Bold')
      .fontSize(9)
      .fillColor('#92400e')
      .text('PRELIMINARY AI RESULT DISCLOSURE:', doc.page.margins.left + 10, boxTop + 7);
    doc
      .font('Helvetica')
      .fontSize(8.5)
      .fillColor('#78350f')
      .text(report.preliminaryDisclosure, doc.page.margins.left + 10, boxTop + 19, {
        width: doc.page.width - doc.page.margins.left - doc.page.margins.right - 20,
      });
    doc.y = boxTop + 52;

    // Student & Assessment Metadata
    writeSectionHeading(doc, '1. Candidate & Assessment Summary');
    const metaLines = [
      `Student Name: ${report.studentNameSnapshot}`,
      `Bridgeon ID: ${report.bridgeonIdSnapshot}`,
      `Grade: ${report.gradeSnapshot}`,
      `Sprint: ${report.sprintTitleSnapshot}`,
      `Assessment Date: ${report.createdAt.toUTCString()}`,
      `Cycle / Attempt: Cycle #${report.cycleNumber} · Attempt #${report.attemptNumber}`,
      `Preliminary Result: ${report.preliminaryResult}`,
    ];
    for (const line of metaLines) {
      doc.font('Helvetica').fontSize(9.5).fillColor('#0f172a').text(line);
    }

    // Overall Summary & Weighting
    writeSectionHeading(doc, '2. Overall Summary, Weighting & Pass Threshold');
    doc.font('Helvetica').fontSize(9.5).text(report.overallSummary);
    doc.moveDown(0.4);
    doc
      .font('Helvetica-Bold')
      .fontSize(9.5)
      .text(
        `Weighting: Theory ${report.weightingAndThreshold.theoryWeightPercent}% / Practical ${report.weightingAndThreshold.practicalWeightPercent}%`
      );
    doc
      .font('Helvetica')
      .fontSize(9.5)
      .text(`Threshold Policy: ${report.weightingAndThreshold.passThresholdExplanation}`);
    doc.moveDown(0.4);
    doc.font('Helvetica-Bold').fontSize(9.5).text('Evaluation Reasoning:');
    doc.font('Helvetica').fontSize(9.5).text(report.evaluationReasoning);

    // Stage Summaries
    writeSectionHeading(doc, '3. Stage Breakdown (Theory & Practical)');
    doc
      .font('Helvetica-Bold')
      .fontSize(9.5)
      .text(`Theory Assessment (${report.theoryResults.totalQuestions} question(s)):`);
    doc.font('Helvetica').fontSize(9.5).text(report.theoryResults.summary);
    doc.moveDown(0.4);
    doc
      .font('Helvetica-Bold')
      .fontSize(9.5)
      .text(
        `Practical Assessment (${report.practicalResults.tasksEvaluated} task(s), ZIP submitted: ${
          report.practicalResults.zipSubmitted ? 'Yes' : 'No'
        }):`
      );
    doc.font('Helvetica').fontSize(9.5).text(report.practicalResults.summary);
    if (report.practicalResults.implementationFeedback.length > 0) {
      doc.moveDown(0.2);
      writeBulletList(doc, report.practicalResults.implementationFeedback);
    }

    // Topic-Wise Ratings
    writeSectionHeading(doc, '4. Topic-wise Ratings (1–5 Scale)');
    doc
      .font('Helvetica-Oblique')
      .fontSize(8.5)
      .fillColor('#475569')
      .text(
        'Scale: 1 = No understanding, 2 = Limited, 3 = Basic, 4 = Good, 5 = Strong. Topics without sufficient evidence are marked "Insufficient Evidence" with no numerical rating.'
      );
    doc.moveDown(0.4);

    for (const tr of report.topicRatings) {
      ensureSpace(doc, 46);
      const ratingLabel = tr.rating !== null ? `${tr.rating} / 5` : 'Insufficient Evidence';
      doc
        .font('Helvetica-Bold')
        .fontSize(9.5)
        .fillColor('#0f172a')
        .text(`${tr.topicTitle} — Rating: ${ratingLabel} (${tr.status})`);
      writeBulletList(doc, tr.supportingEvidence, 'No direct or indirect evidence captured.');
      doc.moveDown(0.3);
    }

    // Strengths, Weaknesses, Recommendations, Limitations
    writeSectionHeading(doc, '5. Strengths, Weaknesses & Revision Recommendations');
    doc.font('Helvetica-Bold').fontSize(9.5).text('Strengths:');
    writeBulletList(doc, report.strengths);
    doc.moveDown(0.3);
    doc.font('Helvetica-Bold').fontSize(9.5).text('Weaknesses / Gaps:');
    writeBulletList(doc, report.weaknesses);
    doc.moveDown(0.3);
    doc.font('Helvetica-Bold').fontSize(9.5).text('Revision Recommendations:');
    writeBulletList(doc, report.revisionRecommendations);
    doc.moveDown(0.3);
    doc.font('Helvetica-Bold').fontSize(9.5).text('Assumptions & Limitations:');
    writeBulletList(doc, report.assumptionsAndLimitations);

    // Full Questions, Answers & Transcripts
    writeSectionHeading(doc, `6. Interview Questions & Transcripts (${answers.length})`);
    if (answers.length === 0) {
      doc
        .font('Helvetica-Oblique')
        .fontSize(9.5)
        .fillColor('#64748b')
        .text('No interview responses were recorded before the assessment ended.');
    }
    for (const ans of answers) {
      ensureSpace(doc, 55);
      const modeLabel =
        ans.inputMode === 'voice' ? 'Voice' : 'Typed Fallback (after STT failure)';
      doc
        .font('Helvetica-Bold')
        .fontSize(9)
        .fillColor('#312e81')
        .text(
          `#${ans.sequenceNumber} [${ans.stage.toUpperCase()}${
            ans.isFollowUp ? ' · FOLLOW-UP' : ''
          }] (${modeLabel})`
        );
      doc
        .font('Helvetica-Bold')
        .fontSize(9.5)
        .fillColor('#0f172a')
        .text(`Q: ${ans.questionText}`);
      doc
        .font('Helvetica')
        .fontSize(9.5)
        .fillColor('#334155')
        .text(`A: ${ans.transcriptText}`);
      doc.moveDown(0.4);
    }

    doc.end();
  });
}

export function MockMateLogo({
  size = 'md',
  tone = 'light',
}: {
  size?: 'sm' | 'md' | 'lg';
  tone?: 'light' | 'dark';
}) {
  const iconSize = size === 'lg' ? 28 : size === 'sm' ? 20 : 22;
  const barColor = tone === 'light' ? '#F5F5F4' : '#18181B';
  const titleColor = tone === 'light' ? '#F5F5F4' : '#111113';
  const subtitleColor = tone === 'light' ? 'rgba(245, 245, 244, 0.65)' : '#71717A';

  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: size === 'lg' ? 12 : 10 }}>
      <svg
        width={iconSize}
        height={iconSize}
        viewBox="0 0 28 28"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <rect
          x="3.5"
          y="7"
          width="5.2"
          height="16.5"
          rx="2.6"
          transform="rotate(20 3.5 7)"
          fill={barColor}
        />
        <rect
          x="14.5"
          y="4.5"
          width="5.2"
          height="19.5"
          rx="2.6"
          transform="rotate(20 14.5 4.5)"
          fill={barColor}
        />
      </svg>
      <div>
        <div
          className="brand-title"
          style={{
            color: titleColor,
            ...(size === 'lg' ? { fontSize: '1.65rem' } : undefined),
          }}
        >
          MockMate
        </div>
        <div
          className="brand-subtitle"
          style={{
            color: subtitleColor,
            ...(size === 'lg' ? { fontSize: '0.72rem' } : undefined),
          }}
        >
          Bridgeon Skillversity
        </div>
      </div>
    </div>
  );
}

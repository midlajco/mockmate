export function MockMateLogo({ size = 'md' }: { size?: 'sm' | 'md' | 'lg' }) {
  const iconSize = size === 'lg' ? 28 : size === 'sm' ? 20 : 22;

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
          x="3"
          y="7"
          width="6.2"
          height="16.5"
          rx="3.1"
          transform="rotate(20 3 7)"
          fill="#C4FA1F"
        />
        <rect
          x="14.5"
          y="4.5"
          width="6.2"
          height="19.5"
          rx="3.1"
          transform="rotate(20 14.5 4.5)"
          fill="#C4FA1F"
        />
      </svg>
      <div>
        <div
          className="brand-title"
          style={size === 'lg' ? { fontSize: '1.55rem' } : undefined}
        >
          MockMate
        </div>
        <div
          className="brand-subtitle"
          style={size === 'lg' ? { fontSize: '0.84rem' } : undefined}
        >
          Bridgeon Skillversity
        </div>
      </div>
    </div>
  );
}

interface Props {
  morale: number;
  factionName: string;
  isBottom: boolean;
}

export default function MoraleTracker({ morale, factionName, isBottom }: Props) {
  const cubes = Array.from({ length: Math.max(0, morale) });

  return (
    <div className={`flex items-center gap-2 ${isBottom ? '' : 'flex-row-reverse'}`}>
      <span className="text-xs font-semibold" style={{ color: '#5b6860' }}>
        {factionName}
      </span>
      <div className="flex gap-1 flex-wrap">
        {cubes.map((_, i) => (
          <div
            key={i}
            className="w-4 h-4 rounded-sm"
            style={{ background: '#8a6a10', border: '1px solid rgba(201,168,76,0.5)' }}
            title="Morale Cube"
          />
        ))}
        {morale === 0 && (
          <span className="text-xs font-bold" style={{ color: '#b8322a' }}>0</span>
        )}
      </div>
      <span className="text-xs" style={{ color: '#7b867d' }}>Morale</span>
    </div>
  );
}

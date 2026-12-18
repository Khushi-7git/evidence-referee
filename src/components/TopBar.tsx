export type WorkspaceTab =
  | 'ledger'
  | 'verdict'
  | 'share'
  | 'accuracy'
  | 'changelog'
  | 'transcripts'
  | 'rubric';

interface TopBarProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  changeLogCount: number;
  onJumpToComposer: () => void;
}

export function TopBar({
  activeTab,
  onSelectTab,
  onJumpToComposer,
}: TopBarProps) {
  const navItems: Array<{ id: WorkspaceTab; label: string }> = [
    { id: 'ledger', label: 'Evidence Ledger' },
    { id: 'verdict', label: 'Verdict' },
    { id: 'share', label: 'Share Link' },
    { id: 'accuracy', label: 'Accuracy Check' },
    { id: 'transcripts', label: 'Transcripts' },
  ];

  return (
    <header className="bg-white border-b border-slate-200">
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            onSelectTab('ledger');
          }}
          className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          Evidence Referee
        </a>

        <nav
          aria-label="Workspace views"
          className="hidden md:flex items-center gap-6 text-sm font-medium"
        >
          {navItems.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`py-5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive
                    ? 'border-slate-900 text-slate-900 font-semibold'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onJumpToComposer}
            className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            Add Transcript
          </button>
        </div>
      </div>
    </header>
  );
}

import { useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, TriangleAlert } from 'lucide-react';
import type { ExecutionLog } from '../../shared/types';

export function LogsView({ logs }: { logs: ExecutionLog[] }) {
  const [channelFilter, setChannelFilter] = useState<'all' | ExecutionLog['channel']>('all');

  const filtered = useMemo(() => {
    if (channelFilter === 'all') return logs;
    return logs.filter((l) => l.channel === channelFilter);
  }, [logs, channelFilter]);

  const channelLabel = (ch: ExecutionLog['channel']) => {
    switch (ch) {
      case 'crawler':
        return '기사 감시';
      case 'gemini':
        return 'Gemini AI';
      case 'naver':
        return '네이버 카페';
      case 'youtube':
        return '유튜브';
      default:
        return '시스템';
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {(
            [
              { id: 'all', label: '전체 로그' },
              { id: 'crawler', label: '기사 감시' },
              { id: 'gemini', label: 'Gemini AI' },
              { id: 'naver', label: '네이버 카페' },
              { id: 'youtube', label: '유튜브' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setChannelFilter(t.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                channelFilter === t.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <span className="text-xs text-slate-500 font-mono tabular-nums">총 {filtered.length}건</span>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">기록된 실행 로그가 없습니다.</div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filtered.map((log) => (
              <div key={log.id} className="px-4 py-3 flex items-start gap-3 text-sm hover:bg-slate-50/60">
                <div className="mt-0.5 shrink-0">
                  {log.level === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  ) : log.level === 'error' ? (
                    <AlertCircle className="w-4 h-4 text-red-600" />
                  ) : log.level === 'warning' ? (
                    <TriangleAlert className="w-4 h-4 text-amber-600" />
                  ) : (
                    <Info className="w-4 h-4 text-blue-600" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="font-mono tabular-nums">
                      {new Date(log.timestamp).toLocaleString('ko-KR', {
                        month: '2-digit',
                        day: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-slate-700">{channelLabel(log.channel)}</span>
                    {log.articleTitle && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="truncate max-w-md text-slate-600">{log.articleTitle}</span>
                      </>
                    )}
                  </div>
                  <p
                    className={`mt-1 text-sm leading-snug ${
                      log.level === 'error' ? 'text-red-700 font-medium' : 'text-slate-800'
                    }`}
                  >
                    {log.message}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

'use client';

import { useEffect, useState } from 'react';
import { jarvisClient } from '@/lib/jarvis-client';
import type { CommandDto } from '@/types/jarvis';

export function useLogs() {
  const [logs, setLogs] = useState<CommandDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<string>('all');
  const [query, setQuery] = useState('');

  useEffect(() => {
    let mounted = true;
    // setLoading(true) intentionally omitted — initial state already true
    jarvisClient
      .listCommands(200)
      .then((l) => {
        if (!mounted) return;
        setLogs(l);
        setLoading(false);
      })
      .catch(() => {
        if (!mounted) return;
        setLogs([]);
        setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const intents = Array.from(new Set(logs.map((l) => l.intent ?? 'unknown')));
  const filtered = logs.filter((l) => {
    if (filter !== 'all' && (l.intent ?? 'unknown') !== filter) return false;
    if (query && !l.transcript.toLowerCase().includes(query.toLowerCase())) return false;
    return true;
  });

  return { logs: filtered, intents, loading, filter, setFilter, query, setQuery };
}

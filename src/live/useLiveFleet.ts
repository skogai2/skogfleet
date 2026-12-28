import { useEffect, useState } from 'react';
import type { LiveFleet } from './types';

/** The live fleet from the local bridge, or null where there is none (a hosted copy). */
export function useLiveFleet(): LiveFleet | null {
  const [live, setLive] = useState<LiveFleet | null>(null);
  useEffect(() => {
    const source = new EventSource('/api/live');
    source.onmessage = (event) => setLive(JSON.parse(event.data));
    source.onerror = () => setLive(null);
    return () => source.close();
  }, []);
  return live;
}

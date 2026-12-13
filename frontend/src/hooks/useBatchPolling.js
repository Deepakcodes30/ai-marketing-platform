import { useEffect, useState } from 'react';
import { POLL_MS } from '../utils/contentBatch';

// A batch is made in the background, so the screen asks again every few seconds while it is still being made (or a video is still joining a post), and stops once it has finished.
// `active` is read from the data the query last returned; the query is given the interval the next time it renders.
export default function useBatchPolling(active) {
  const [polling, setPolling] = useState(false);
  useEffect(() => { setPolling(!!active); }, [active]);
  return polling ? POLL_MS : 0;
}

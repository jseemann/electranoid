// URL of the shared top 10 (the Cloudflare Worker in worker/), e.g.
// 'https://electranoid-scores.yourname.workers.dev'. Leave empty to keep
// scores on each device only.
export const SCORE_SERVER = 'https://electranoid-scores.jseemann.workers.dev';

// the family players: picked after each game, and each one's best is shown
// under the Top 10. Keep in step with PLAYERS in worker/worker.js.
export const PLAYERS = ['Katie', 'Ellie', 'Jason', 'Ann', 'David', 'Debra'];

// how many scores the shared table keeps (SIZE in worker/worker.js)
export const TOP = 8;

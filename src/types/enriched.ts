import type { Unterrichtsstunden } from './app';

export type EnrichedUnterrichtsstunden = Unterrichtsstunden & {
  schuelerName: string;
  lehrkraftName: string;
};

import type { Experiment } from './format';
import { BASIC } from './lib-basic';
import { MORE } from './lib-more';
/** built-in experiments, in teaching order */
export const LIBRARY: Experiment[] = [...BASIC, ...MORE];
export const GROUPS: Record<Experiment['group'], string> = { instrument: 'เครื่องมือวัด', analog: 'วงจรอนาลอก', semi: 'สารกึ่งตัวนำ', digital: 'วงจรดิจิทัล', custom: 'ใบงานของครู' };

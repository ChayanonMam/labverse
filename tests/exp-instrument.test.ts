import { LIBRARY } from '../src/labs/electronics/exp/library';
import { suite } from './exp';
suite(LIBRARY.filter((e) => e.group === 'instrument'));

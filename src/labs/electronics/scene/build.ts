// The 3D side of the equipment registry.
import type { DeviceId } from '../core/types';
import type { Device } from './device';
import { makeGen } from './gen';
import { makeMeter } from './meter';
import { makeScope } from './scope';
import { makeTrainer } from './trainer';
/** `res` is the texture resolution in pixels per centimetre */
export const BUILD: Record<DeviceId, (res: number) => Device> = { trainer: makeTrainer, scope: makeScope, gen: makeGen, meter: makeMeter };

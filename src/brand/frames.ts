// Static imports give both offline builds a closed set of reviewed assets.
import type { PersonaProps } from '../conversation/Persona.js';
import type { AssistantProfile } from './portrait.js';
import classicIdle from './portraits/classic.webp?no-inline';
import classicThinking from './portraits/classic-thinking.webp?no-inline';
import classicSearching from './portraits/classic-searching.webp?no-inline';
import classicExecuting from './portraits/classic-executing.webp?no-inline';
import classicWaiting from './portraits/classic-waiting.webp?no-inline';
import classicSuccess from './portraits/classic-success.webp?no-inline';
import classicFailed from './portraits/classic-failed.webp?no-inline';
import classicSpeaking from './portraits/classic-speaking.webp?no-inline';
import classicBlink from './portraits/classic-blink.webp?no-inline';
import classicWork from './pets/classic/work.svg?no-inline';

import foldIdle from './portraits/fold.webp?no-inline';
import foldThinking from './portraits/fold-thinking.webp?no-inline';
import foldSearching from './portraits/fold-searching.webp?no-inline';
import foldExecuting from './portraits/fold-executing.webp?no-inline';
import foldWaiting from './portraits/fold-waiting.webp?no-inline';
import foldSuccess from './portraits/fold-success.webp?no-inline';
import foldFailed from './portraits/fold-failed.webp?no-inline';
import foldSpeaking from './portraits/fold-speaking.webp?no-inline';
import foldBlink from './portraits/fold-blink.webp?no-inline';
import foldWork from './pets/fold/work.svg?no-inline';

import chickIdle from './portraits/chick.webp?no-inline';
import chickThinking from './portraits/chick-thinking.webp?no-inline';
import chickSearching from './portraits/chick-searching.webp?no-inline';
import chickExecuting from './portraits/chick-executing.webp?no-inline';
import chickWaiting from './portraits/chick-waiting.webp?no-inline';
import chickSuccess from './portraits/chick-success.webp?no-inline';
import chickFailed from './portraits/chick-failed.webp?no-inline';
import chickSpeaking from './portraits/chick-speaking.webp?no-inline';
import chickBlink from './portraits/chick-blink.webp?no-inline';
import chickWork from './pets/chick/work.svg?no-inline';

type Frame = Parameters<PersonaProps['portrait']>[0] | 'work';
export const frames: Record<AssistantProfile, Record<Frame, string>> = {
  classic: {
    idle: classicIdle, thinking: classicThinking,
    searching: classicSearching, executing: classicExecuting,
    waiting: classicWaiting, success: classicSuccess,
    failed: classicFailed, speaking: classicSpeaking,
    blink: classicBlink, work: classicWork,
  },
  fold: {
    idle: foldIdle, thinking: foldThinking,
    searching: foldSearching, executing: foldExecuting,
    waiting: foldWaiting, success: foldSuccess,
    failed: foldFailed, speaking: foldSpeaking,
    blink: foldBlink, work: foldWork,
  },
  chick: {
    idle: chickIdle, thinking: chickThinking,
    searching: chickSearching, executing: chickExecuting,
    waiting: chickWaiting, success: chickSuccess,
    failed: chickFailed, speaking: chickSpeaking,
    blink: chickBlink, work: chickWork,
  },
};

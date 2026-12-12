import type { PersonaState } from '../conversation/Persona.js';
import type { AssistantProfile } from './portrait.js';

// Vite emits files next to the host bundle. Only URL strings enter the JS chunk.
const urls = import.meta.glob<string>('./motion/*/*.{webp,png}', {
  eager: true, query: '?no-inline', import: 'default',
});

export function motionFor(profile: AssistantProfile, state: PersonaState): string | undefined {
  return urls[`./motion/${profile}/${state}.webp`];
}

export function posterFor(profile: AssistantProfile, state: PersonaState): string | undefined {
  return urls[`./motion/${profile}/${state}.png`];
}

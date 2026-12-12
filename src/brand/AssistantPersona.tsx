import { useState } from 'react';
import { Persona, type PersonaProps, type PersonaState } from '../conversation/Persona.js';
import { frames } from './frames.js';
import { personaLabels, type AssistantProfile } from './portrait.js';

const people = {classic: '小L', fold: '小X', chick: '小C'};
const pets = {classic: '方糖', fold: '折角团', chick: '小C'};

export function AssistantPersona({ profile, state, size, motion, poster, motionPreference }: {
  profile: AssistantProfile; state: PersonaState; size: number; motion?: PersonaProps['motion']; poster?: string;
  motionPreference?: PersonaProps['motionPreference'];
}) {
  const images = frames[profile];
  const [failedPoster, setFailedPoster] = useState<string>();
  const still = poster !== failedPoster ? poster : undefined;
  const name = (state === 'mcp' || state === 'cua' ? pets : people)[profile];
  const label = personaLabels[state] ? name + ' · ' + personaLabels[state] : name;
  return <span className="dc-assistant-portrait" data-profile={profile} role="img" aria-label={label}
    onErrorCapture={still ? () => setFailedPoster(still) : undefined}>
    <Persona state={state} size={size} portrait={pose => pose === state && still ? still : images[pose]}
      workPet={still ?? images.work} motion={motion} motionPreference={motionPreference} />
  </span>;
}

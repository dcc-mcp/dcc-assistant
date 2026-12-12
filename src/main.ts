import './base.css';
import './agent-ui/styles.css';
import './cuemesh/workbench.css';
import './conversation/conversation.css';
import './conversation/activity-dots.css';
import './brand.css';
import './cuemesh/composer.css';
// The static host loads this same stylesheet. Scoped overrides must follow the base skin.
import './conversation/host.css';
import { mountAssistant } from './host.js';
mountAssistant(document.getElementById('root')!);

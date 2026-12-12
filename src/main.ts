import './base.css';
import './agent-ui/styles.css';
import './cuemesh/workbench.css';
import './conversation/conversation.css';
import './brand.css';
import { mountAssistant } from './host.js';
mountAssistant(document.getElementById('root')!);

import './base.css';
import './agent-ui/styles.css';
import './cuemesh/workbench.css';
// Offline and native mounts use the same module instance in the packaged build.
const hostModule = new URL('./host.js', document.baseURI).href;
void import(/* @vite-ignore */ hostModule).then(({mountAssistant}) => {
  mountAssistant(document.getElementById('root')!);
});

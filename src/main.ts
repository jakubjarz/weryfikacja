import './style.css';
import { AppController } from './core/AppController';

declare global {
  interface Window {
    __AGY_APP__?: AppController;
  }
}

const appRoot = document.querySelector<HTMLElement>('#app');
if (!appRoot) {
  throw new Error('Brak kontenera #app w index.html');
}

const controller = new AppController(appRoot);
window.__AGY_APP__ = controller;
void controller.start();

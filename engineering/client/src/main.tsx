import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/app';
import { reloadOnUpdate } from './lib/reload-on-update';
import './styles/app.css';

const root = document.getElementById('root');
if (!root) throw new Error('#root is missing from index.html');
reloadOnUpdate();
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

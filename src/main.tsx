import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ErrorBoundary } from './components/ErrorBoundary';
import App from './App';
import './index.css';

const rootEl = document.getElementById('root');

function showBootError(message: string) {
  if (!rootEl || rootEl.childElementCount > 0) return;
  const wrap = document.createElement('div');
  wrap.className = 'min-h-screen bg-[#F9F7F2] text-[#1D241C] flex items-center justify-center p-6';
  const card = document.createElement('div');
  card.className = 'max-w-md w-full bg-[#FFFEFB] border border-[#E3DFD6] rounded-3xl p-8 text-center space-y-3';
  const title = document.createElement('h1');
  title.className = 'text-lg font-semibold';
  title.textContent = 'PulsePilot could not finish loading';
  const body = document.createElement('p');
  body.className = 'text-sm text-[#5A6357] break-words';
  body.textContent = message.slice(0, 260);
  const btn = document.createElement('button');
  btn.className = 'mt-2 inline-flex items-center px-5 py-2.5 bg-[#1D241C] text-[#F9F7F2] text-sm font-medium rounded-full';
  btn.textContent = 'Reload page';
  btn.onclick = () => window.location.reload();
  card.append(title, body, btn);
  wrap.append(card);
  rootEl.replaceChildren(wrap);
}

window.addEventListener('error', (event) => {
  showBootError(event.message || 'Unexpected startup error.');
});

window.addEventListener('unhandledrejection', (event) => {
  const reason = event.reason instanceof Error ? event.reason.message : String(event.reason || 'Unexpected startup rejection.');
  showBootError(reason);
});

try {
  if (!rootEl) {
    throw new Error('Root element not found.');
  }
  createRoot(rootEl).render(
    <StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </StrictMode>
  );
} catch (err) {
  showBootError(err instanceof Error ? err.message : 'Could not start PulsePilot.');
}

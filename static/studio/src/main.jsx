import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import './styles.css';

window.addEventListener('error', (event) => {
  const el = document.getElementById('root');
  if (el) {
    el.innerText = `Window Error: ${event.message || event.error}`;
  }
});

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return (
        <div style={{ padding: 24, color: '#fda4af', fontFamily: 'monospace' }}>
          <h3>BlastLab UI Error</h3>
          <pre>{this.state.error?.stack || this.state.error?.message || String(this.state.error)}</pre>
        </div>
      );
    }
    return this.props.children;
  }
}

try {
  const rootEl = document.getElementById('root');
  if (rootEl) {
    ReactDOM.createRoot(rootEl).render(
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    );
  }
} catch (err) {
  const el = document.getElementById('root');
  if (el) {
    el.innerText = `Mount Error: ${err?.stack || err?.message || String(err)}`;
  }
}

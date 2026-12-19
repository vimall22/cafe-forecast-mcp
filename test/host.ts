// The test host for the view test, bundled for the browser by scripts/view-test.ts.
// It plays the MCP Apps host with the ext-apps SDK's own AppBridge, so the view is
// checked against the official host side, inside a sandboxed iframe under the
// restrictive default CSP the spec requires for a view that declares no csp.
import { AppBridge, PostMessageTransport } from '@modelcontextprotocol/ext-apps/app-bridge';

const DEFAULT_CSP = "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' data:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'self'";

interface RunArgs { html: string; args: Record<string, unknown>; result: unknown; width: number; theme: 'light' | 'dark' }

declare global {
  interface Window { runView: (a: RunArgs) => Promise<{ initialized: boolean; sizes: { width: number; height: number }[] }> }
}

window.runView = async ({ html, args, result, width, theme }) => {
  document.body.style.background = theme === 'dark' ? '#14181f' : '#ffffff';
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.style.cssText = `width:${width}px;height:120px;border:0;display:block;`;
  document.getElementById('stage')!.appendChild(frame);
  const sizes: { width: number; height: number }[] = [];
  let initialized = false;
  const bridge = new AppBridge(null, { name: 'view-test-host', version: '1.0.0' }, { logging: {} }, {
    hostContext: {
      theme, displayMode: 'inline', availableDisplayModes: ['inline'], platform: 'web',
      locale: 'en-US', timeZone: 'UTC', containerDimensions: { width, maxHeight: 1200 },
    },
  });
  bridge.onsizechange = ({ width: w, height: h }) => {
    sizes.push({ width: w ?? 0, height: h ?? 0 });
    if (h) frame.style.height = `${h}px`;
  };
  const ready = new Promise<void>((resolve) => { bridge.oninitialized = () => { initialized = true; resolve(); }; });
  // Listen first, then load the view: its ui/initialize goes out as soon as its script runs.
  await bridge.connect(new PostMessageTransport(frame.contentWindow!, frame.contentWindow!));
  frame.srcdoc = html.replace('<head>', `<head><meta http-equiv="Content-Security-Policy" content="${DEFAULT_CSP}">`);
  await Promise.race([ready, new Promise((_, reject) => setTimeout(() => reject(new Error('The view never sent initialized')), 5000))]);
  await bridge.sendToolInput({ arguments: args });
  await bridge.sendToolResult(result as never);
  await new Promise((r) => setTimeout(r, 600));
  return { initialized, sizes };
};

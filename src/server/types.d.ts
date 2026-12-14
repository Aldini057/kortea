declare module 'qrcode/lib/browser.js' {
  import type { QRCodeToStringOptions } from 'qrcode';
  const QRCodeBrowser: {
    toString(text: string, options?: QRCodeToStringOptions): Promise<string>;
  };
  export default QRCodeBrowser;
}

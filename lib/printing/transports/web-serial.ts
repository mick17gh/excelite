type SerialPortLike = {
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
  open(options: { baudRate: number }): Promise<void>;
};

type SerialLike = {
  getPorts(): Promise<SerialPortLike[]>;
  requestPort(): Promise<SerialPortLike>;
};

declare global {
  interface Window {
    __servgoSerialPort?: SerialPortLike;
  }
}

function serialApi(): SerialLike | null {
  if (typeof navigator === "undefined" || !("serial" in navigator)) return null;
  return (navigator as Navigator & { serial: SerialLike }).serial;
}

export function isWebSerialSupported(): boolean {
  return serialApi() !== null;
}

/** True when this browser already has permission for a USB printer (no prompt needed). */
export async function hasGrantedSerialPort(): Promise<boolean> {
  const serial = serialApi();
  if (!serial) return false;
  if (window.__servgoSerialPort?.writable) return true;
  return (await serial.getPorts()).length > 0;
}

async function openPort(port: SerialPortLike): Promise<SerialPortLike> {
  if (!port.writable) await port.open({ baudRate: 9600 });
  window.__servgoSerialPort = port;
  return port;
}

/**
 * Ask the user to pick the USB printer. Must be called from a click handler;
 * Chrome remembers the choice so later prints connect silently.
 */
export async function connectUsbPrinter(): Promise<void> {
  const serial = serialApi();
  if (!serial) throw new Error("USB thermal printing requires Chrome or Edge on a computer");
  await openPort(await serial.requestPort());
}

async function getPort(): Promise<SerialPortLike> {
  const serial = serialApi();
  if (!serial) throw new Error("USB thermal printing requires Chrome or Edge on a computer");
  const cached = window.__servgoSerialPort;
  if (cached?.writable) return cached;
  const ports = await serial.getPorts();
  const port = ports[0] ?? (await serial.requestPort());
  return openPort(port);
}

export async function sendViaWebSerial(bytes: Uint8Array): Promise<void> {
  const port = await getPort();
  if (!port.writable) throw new Error("USB printer is not ready");
  const writer = port.writable.getWriter();
  try {
    await writer.write(bytes);
  } finally {
    writer.releaseLock();
  }
}

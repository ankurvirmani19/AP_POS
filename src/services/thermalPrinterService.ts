import { cents, formatAuDateTime, money, taxLabel } from '../lib/format';
import {
  ABN,
  COMPANY,
  type RefundTransaction,
  type SaleTransaction,
} from '../types/pos';

export type PrinterConnectionMode = 'bluetooth' | 'serial';
export type ThermalPaperWidth = '80mm' | '58mm';

export interface PrinterSettings {
  paperWidth: ThermalPaperWidth;
  autoPrintOnSale: boolean;
  openCashDrawer: boolean;
  baudRate: number;
  lastPrinterName: string;
  lastMode: PrinterConnectionMode | null;
}

export interface PrinterStatus {
  connected: boolean;
  mode: PrinterConnectionMode | null;
  name: string;
  details: string;
}

interface WebBluetoothCharacteristic {
  uuid: string;
  properties: {
    write: boolean;
    writeWithoutResponse: boolean;
  };
  writeValueWithResponse?: (value: BufferSource) => Promise<void>;
  writeValueWithoutResponse?: (value: BufferSource) => Promise<void>;
  writeValue?: (value: BufferSource) => Promise<void>;
}

interface WebBluetoothService {
  uuid: string;
  getCharacteristics: () => Promise<WebBluetoothCharacteristic[]>;
}

interface WebBluetoothServer {
  connected: boolean;
  connect: () => Promise<WebBluetoothServer>;
  disconnect: () => void;
  getPrimaryServices: () => Promise<WebBluetoothService[]>;
}

interface WebBluetoothDevice {
  id: string;
  name?: string;
  gatt?: WebBluetoothServer;
  addEventListener: (type: string, listener: () => void) => void;
}

interface WebSerialPort {
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
  open: (options: { baudRate: number; dataBits?: number; stopBits?: number; parity?: string }) => Promise<void>;
  close: () => Promise<void>;
  getInfo?: () => { usbVendorId?: number; usbProductId?: number };
}

interface NavigatorWithHardware extends Navigator {
  bluetooth?: {
    requestDevice: (options: {
      acceptAllDevices?: boolean;
      filters?: Array<{ namePrefix?: string; services?: string[] }>;
      optionalServices?: string[];
    }) => Promise<WebBluetoothDevice>;
    getDevices?: () => Promise<WebBluetoothDevice[]>;
  };
  serial?: {
    requestPort: (options?: { filters?: Array<{ usbVendorId?: number }> }) => Promise<WebSerialPort>;
    getPorts?: () => Promise<WebSerialPort[]>;
  };
}

const PRINTER_SETTINGS_KEY = 'pos-thermal-printer-settings-v1';

const DEFAULT_SETTINGS: PrinterSettings = {
  paperWidth: '80mm',
  autoPrintOnSale: false,
  openCashDrawer: false,
  baudRate: 38400,
  lastPrinterName: '',
  lastMode: null,
};

// Common BLE GATT service UUIDs for Epson TM-m30III and ESC/POS thermal receipt printers
const PRINTER_BLE_OPTIONAL_SERVICES = [
  '49535343-fe7d-4ae5-8fa9-9fafd205e455', // Transparent UART / Epson TM BLE
  '000018f0-0000-1000-8000-00805f9b34fb', // Standard BLE POS thermal printer service
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2', // Star / ESC-POS BLE service
  '6e400001-b5a3-f393-e0a9-e50e24dcca9e', // Nordic UART Service
  '0000ffe0-0000-1000-8000-00805f9b34fb', // Generic BLE serial UART
  '0000ff00-0000-1000-8000-00805f9b34fb', // Vendor thermal printer service
  '0000ae30-0000-1000-8000-00805f9b34fb', // Alternate BLE thermal printer
  '0000af30-0000-1000-8000-00805f9b34fb', // Alternate BLE thermal printer
  '38eb4a80-c570-11e3-9507-0002a5d5c51b', // Seiko / Epson BLE GATT
];

const PREFERRED_WRITE_CHAR_UUIDS = new Set([
  '49535343-8841-43f4-a8d4-ecbe34729bb3',
  '00002af1-0000-1000-8000-00805f9b34fb',
  'bef8d6c9-9c21-4c9e-b632-bd58c1009f9f',
  '6e400002-b5a3-f393-e0a9-e50e24dcca9e',
  '0000ffe1-0000-1000-8000-00805f9b34fb',
  '0000ff02-0000-1000-8000-00805f9b34fb',
]);

let activeBleDevice: WebBluetoothDevice | null = null;
let activeBleChar: WebBluetoothCharacteristic | null = null;
let activeSerialPort: WebSerialPort | null = null;
let activeStatus: PrinterStatus = {
  connected: false,
  mode: null,
  name: '',
  details: '',
};
const statusListeners = new Set<(status: PrinterStatus) => void>();

function emitStatus(next: PrinterStatus) {
  activeStatus = next;
  statusListeners.forEach((cb) => cb(activeStatus));
}

export function getPrinterStatus(): PrinterStatus {
  return activeStatus;
}

export function subscribePrinterStatus(
  listener: (status: PrinterStatus) => void
): () => void {
  statusListeners.add(listener);
  listener(activeStatus);
  return () => {
    statusListeners.delete(listener);
  };
}

export function getPrinterCapabilities(): {
  bluetoothSupported: boolean;
  serialSupported: boolean;
} {
  const nav = navigator as NavigatorWithHardware;
  return {
    bluetoothSupported: typeof nav.bluetooth?.requestDevice === 'function',
    serialSupported: typeof nav.serial?.requestPort === 'function',
  };
}

export function loadPrinterSettings(): PrinterSettings {
  try {
    const raw = localStorage.getItem(PRINTER_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<PrinterSettings>;
    return {
      paperWidth: parsed.paperWidth === '58mm' ? '58mm' : '80mm',
      autoPrintOnSale: Boolean(parsed.autoPrintOnSale),
      openCashDrawer: Boolean(parsed.openCashDrawer),
      baudRate:
        typeof parsed.baudRate === 'number' && parsed.baudRate > 0
          ? parsed.baudRate
          : 38400,
      lastPrinterName:
        typeof parsed.lastPrinterName === 'string' ? parsed.lastPrinterName : '',
      lastMode:
        parsed.lastMode === 'bluetooth' || parsed.lastMode === 'serial'
          ? parsed.lastMode
          : null,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function savePrinterSettings(settings: PrinterSettings): void {
  try {
    localStorage.setItem(PRINTER_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}

function mapHardwareError(err: unknown, mode: PrinterConnectionMode): string {
  const e = err as { name?: string; message?: string } | undefined;
  const name = e?.name || '';
  const msg = e?.message || '';

  if (name === 'NotFoundError') {
    return mode === 'bluetooth'
      ? 'No Bluetooth printer was selected. Make sure the Epson TM-m30III is powered on and paired.'
      : 'No serial COM port was selected.';
  }
  if (name === 'SecurityError' || /permissions policy|not allowed/i.test(msg)) {
    return mode === 'bluetooth'
      ? 'Bluetooth access is blocked in this embedded frame. Open the standalone app URL in Chrome or Edge to connect directly to the printer.'
      : 'Serial port access is blocked in this embedded frame. Open the standalone app URL in Chrome or Edge to connect.';
  }
  if (name === 'NetworkError' || name === 'NotConnectedError') {
    return 'Could not establish a link with the printer. Verify it is awake, paired in system Bluetooth settings, and within range.';
  }
  if (name === 'InvalidStateError') {
    return 'Printer connection is busy or already open. Disconnect and reconnect.';
  }
  return msg || 'Unable to communicate with the thermal printer.';
}

async function resolveBleWritableCharacteristic(
  device: WebBluetoothDevice
): Promise<WebBluetoothCharacteristic> {
  if (!device.gatt) {
    throw new Error('This Bluetooth device does not expose a GATT server.');
  }
  const server = device.gatt.connected ? device.gatt : await device.gatt.connect();
  const services = await server.getPrimaryServices();

  const candidates: WebBluetoothCharacteristic[] = [];
  for (const svc of services) {
    try {
      const chars = await svc.getCharacteristics();
      for (const ch of chars) {
        if (ch.properties.write || ch.properties.writeWithoutResponse) {
          candidates.push(ch);
        }
      }
    } catch {
      // skip unreadable services
    }
  }

  if (candidates.length === 0) {
    throw new Error(
      'Connected via Bluetooth, but no printable ESC/POS GATT write service was found. Try pairing the Epson TM-m30III as a Bluetooth Serial COM port and use "Connect via Bluetooth Serial".'
    );
  }

  const preferred = candidates.find((c) =>
    PREFERRED_WRITE_CHAR_UUIDS.has(c.uuid.toLowerCase())
  );
  return preferred ?? candidates[0];
}

export async function disconnectThermalPrinter(): Promise<void> {
  try {
    if (activeBleDevice?.gatt?.connected) {
      activeBleDevice.gatt.disconnect();
    }
  } catch {
    // ignore disconnect errors
  }
  activeBleDevice = null;
  activeBleChar = null;

  try {
    if (activeSerialPort) {
      await activeSerialPort.close();
    }
  } catch {
    // ignore serial close errors
  }
  activeSerialPort = null;

  emitStatus({
    connected: false,
    mode: null,
    name: '',
    details: '',
  });
}

export async function connectBluetoothPrinter(): Promise<PrinterStatus> {
  const nav = navigator as NavigatorWithHardware;
  if (typeof nav.bluetooth?.requestDevice !== 'function') {
    throw new Error(
      'Web Bluetooth is not supported in this browser. Use Google Chrome or Microsoft Edge over HTTPS, or connect via Browser Print.'
    );
  }

  try {
    const device = await nav.bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: PRINTER_BLE_OPTIONAL_SERVICES,
    });

    await disconnectThermalPrinter();
    const writableChar = await resolveBleWritableCharacteristic(device);

    device.addEventListener('gattserverdisconnected', () => {
      if (activeBleDevice?.id === device.id) {
        activeBleDevice = null;
        activeBleChar = null;
        emitStatus({
          connected: false,
          mode: null,
          name: '',
          details: 'Bluetooth printer disconnected.',
        });
      }
    });

    const printerName = device.name?.trim() || 'Bluetooth Thermal Printer';
    activeBleDevice = device;
    activeBleChar = writableChar;

    const currentSettings = loadPrinterSettings();
    savePrinterSettings({
      ...currentSettings,
      lastPrinterName: printerName,
      lastMode: 'bluetooth',
    });

    const nextStatus: PrinterStatus = {
      connected: true,
      mode: 'bluetooth',
      name: printerName,
      details: `Bluetooth GATT (${writableChar.uuid.slice(0, 8)})`,
    };
    emitStatus(nextStatus);
    return nextStatus;
  } catch (err) {
    throw new Error(mapHardwareError(err, 'bluetooth'));
  }
}

export async function connectSerialPrinter(baudRate: number): Promise<PrinterStatus> {
  const nav = navigator as NavigatorWithHardware;
  if (typeof nav.serial?.requestPort !== 'function') {
    throw new Error(
      'Web Serial is not supported in this browser. Use Google Chrome or Microsoft Edge on desktop.'
    );
  }

  try {
    const port = await nav.serial.requestPort();
    await disconnectThermalPrinter();
    await port.open({
      baudRate: baudRate || 38400,
      dataBits: 8,
      stopBits: 1,
      parity: 'none',
    });

    activeSerialPort = port;
    const info = port.getInfo?.();
    const isEpson = info?.usbVendorId === 0x04b8;
    const printerName = isEpson
      ? 'EPSON TM-m30III (Serial)'
      : 'Bluetooth Serial Thermal Printer';

    const currentSettings = loadPrinterSettings();
    savePrinterSettings({
      ...currentSettings,
      baudRate: baudRate || 38400,
      lastPrinterName: printerName,
      lastMode: 'serial',
    });

    const nextStatus: PrinterStatus = {
      connected: true,
      mode: 'serial',
      name: printerName,
      details: `Serial COM @ ${baudRate || 38400} baud`,
    };
    emitStatus(nextStatus);
    return nextStatus;
  } catch (err) {
    throw new Error(mapHardwareError(err, 'serial'));
  }
}

export async function tryReconnectAuthorizedPrinter(): Promise<PrinterStatus | null> {
  if (activeStatus.connected) return activeStatus;
  const nav = navigator as NavigatorWithHardware;
  const settings = loadPrinterSettings();

  if (
    settings.lastMode === 'bluetooth' &&
    typeof nav.bluetooth?.getDevices === 'function'
  ) {
    try {
      const devices = await nav.bluetooth.getDevices();
      const match =
        devices.find((d) => d.name && d.name === settings.lastPrinterName) ??
        devices[0];
      if (match) {
        const ch = await resolveBleWritableCharacteristic(match);
        activeBleDevice = match;
        activeBleChar = ch;
        const next: PrinterStatus = {
          connected: true,
          mode: 'bluetooth',
          name: match.name?.trim() || 'Bluetooth Thermal Printer',
          details: `Bluetooth GATT (${ch.uuid.slice(0, 8)})`,
        };
        emitStatus(next);
        return next;
      }
    } catch {
      // silent fallback
    }
  }

  if (
    settings.lastMode === 'serial' &&
    typeof nav.serial?.getPorts === 'function'
  ) {
    try {
      const ports = await nav.serial.getPorts();
      if (ports.length > 0) {
        const port = ports[0];
        if (!port.writable) {
          await port.open({
            baudRate: settings.baudRate || 38400,
            dataBits: 8,
            stopBits: 1,
            parity: 'none',
          });
        }
        activeSerialPort = port;
        const info = port.getInfo?.();
        const next: PrinterStatus = {
          connected: true,
          mode: 'serial',
          name:
            info?.usbVendorId === 0x04b8
              ? 'EPSON TM-m30III (Serial)'
              : settings.lastPrinterName || 'Bluetooth Serial Printer',
          details: `Serial COM @ ${settings.baudRate || 38400} baud`,
        };
        emitStatus(next);
        return next;
      }
    } catch {
      // silent fallback
    }
  }

  return null;
}

// --- ESC/POS Byte Builder ---
const ESC = 0x1b;
const GS = 0x1d;
const textEncoder = new TextEncoder();

function sanitizeEscPosText(str: string): string {
  return String(str ?? '')
    .replace(/×/g, 'x')
    .replace(/−|–|—/g, '-')
    .replace(/·/g, '.')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^\x20-\x7e\n]/g, ' ');
}

function encodeLine(str = ''): number[] {
  return Array.from(textEncoder.encode(`${sanitizeEscPosText(str)}\n`));
}

function padPair(left: string, right: string, cols: number): string {
  const l = sanitizeEscPosText(left);
  const r = sanitizeEscPosText(right);
  const space = cols - l.length - r.length;
  if (space >= 1) {
    return `${l}${' '.repeat(space)}${r}`;
  }
  const maxLeft = Math.max(4, cols - r.length - 1);
  return `${l.slice(0, maxLeft)} ${r}`;
}

function wrapText(text: string, cols: number): string[] {
  const clean = sanitizeEscPosText(text).trim();
  if (!clean) return [];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if (!cur) {
      cur = w.slice(0, cols);
    } else if (cur.length + 1 + w.length <= cols) {
      cur = `${cur} ${w}`;
    } else {
      lines.push(cur);
      cur = w.slice(0, cols);
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

export function buildReceiptEscPos(
  sale: SaleTransaction,
  refunds: RefundTransaction[],
  settings: PrinterSettings
): Uint8Array {
  const cols = settings.paperWidth === '58mm' ? 32 : 48;
  const rule = '-'.repeat(cols);
  const bytes: number[] = [];

  // Initialize printer (ESC @) + Font A (ESC M 0)
  bytes.push(ESC, 0x40, ESC, 0x4d, 0x00);

  // Header centered
  bytes.push(ESC, 0x61, 0x01); // Center
  bytes.push(ESC, 0x45, 0x01, GS, 0x21, 0x01); // Bold + Double height
  bytes.push(...encodeLine(COMPANY));
  bytes.push(GS, 0x21, 0x00, ESC, 0x45, 0x00);
  bytes.push(...encodeLine(`ABN ${ABN}`));
  if (sale.loc) {
    bytes.push(...encodeLine(sale.loc));
  }
  bytes.push(...encodeLine(rule));
  bytes.push(ESC, 0x45, 0x01);
  bytes.push(...encodeLine('TAX RECEIPT'));
  bytes.push(ESC, 0x45, 0x00);

  // Meta left-aligned
  bytes.push(ESC, 0x61, 0x00); // Left
  bytes.push(...encodeLine(padPair(`Receipt #${sale.receiptNo}`, formatAuDateTime(sale.time), cols)));
  bytes.push(
    ...encodeLine(
      padPair(
        `Clerk: ${sale.clerk || '-'}`,
        `${sale.units} item${sale.units > 1 ? 's' : ''}`,
        cols
      )
    )
  );
  if (sale.member) {
    bytes.push(...encodeLine(`EMA member: ${sale.member}`));
  }
  bytes.push(...encodeLine(rule));

  // Sale item lines
  for (const l of sale.lines) {
    const qtyLabel = `${l.qty} x ${l.name}`;
    const linePrice = money(l.qty * l.price);
    if (qtyLabel.length + linePrice.length + 1 <= cols) {
      bytes.push(...encodeLine(padPair(qtyLabel, linePrice, cols)));
    } else {
      const wrapped = wrapText(qtyLabel, Math.max(12, cols - linePrice.length - 1));
      wrapped.forEach((seg, idx) => {
        if (idx === 0) {
          bytes.push(...encodeLine(padPair(seg, linePrice, cols)));
        } else {
          bytes.push(...encodeLine(`  ${seg}`));
        }
      });
    }
    if (l.qty > 1) {
      bytes.push(...encodeLine(`  @ ${money(l.price)} each`));
    }
  }

  bytes.push(...encodeLine(rule));
  bytes.push(...encodeLine(padPair('Amount excluding tax', money(sale.total - sale.tax), cols)));
  bytes.push(
    ...encodeLine(padPair(`Tax included${taxLabel(sale.lines)}`, money(sale.tax), cols))
  );
  bytes.push(ESC, 0x45, 0x01, GS, 0x21, 0x01); // Bold + Double height
  bytes.push(...encodeLine(padPair('TOTAL', money(sale.total), cols)));
  bytes.push(GS, 0x21, 0x00, ESC, 0x45, 0x00);

  const saleRefunds = refunds.filter((r) => r.saleDocId === sale.docId);
  if (saleRefunds.length > 0) {
    const refundedTotalC = Math.min(
      cents(sale.total),
      saleRefunds.reduce((sum, r) => sum + cents(r.total), 0)
    );
    const refundedTaxC = Math.min(
      cents(sale.tax),
      saleRefunds.reduce((sum, r) => sum + cents(r.tax), 0)
    );
    const netTotal = Math.max(0, cents(sale.total) - refundedTotalC) / 100;
    const netTax = Math.max(0, cents(sale.tax) - refundedTaxC) / 100;

    bytes.push(...encodeLine(rule));
    bytes.push(ESC, 0x45, 0x01);
    bytes.push(...encodeLine('REFUNDS APPLIED'));
    bytes.push(ESC, 0x45, 0x00);
    for (const rf of saleRefunds) {
      bytes.push(
        ...encodeLine(
          padPair(`${rf.ref} (${rf.units} item${rf.units > 1 ? 's' : ''})`, `-${money(rf.total)}`, cols)
        )
      );
      if (rf.reason) {
        wrapText(`Reason: ${rf.reason}`, cols).forEach((ln) =>
          bytes.push(...encodeLine(ln))
        );
      }
    }
    bytes.push(...encodeLine(padPair('Net tax', money(netTax), cols)));
    bytes.push(ESC, 0x45, 0x01);
    bytes.push(...encodeLine(padPair('NET TOTAL', money(netTotal), cols)));
    bytes.push(ESC, 0x45, 0x00);
  }

  bytes.push(ESC, 0x61, 0x01); // Center
  bytes.push(...encodeLine(''));
  bytes.push(...encodeLine('Prices include tax. Thank you.'));
  bytes.push(...encodeLine(''));
  bytes.push(...encodeLine(''));

  // Feed & Partial Cut (GS V 66 3)
  bytes.push(GS, 0x56, 0x42, 0x03);

  // Optional Cash Drawer Kick (ESC p 0 25 250)
  if (settings.openCashDrawer) {
    bytes.push(ESC, 0x70, 0x00, 0x19, 0xfa);
  }

  return new Uint8Array(bytes);
}

export function buildTestSlipEscPos(
  printerName: string,
  settings: PrinterSettings
): Uint8Array {
  const cols = settings.paperWidth === '58mm' ? 32 : 48;
  const rule = '-'.repeat(cols);
  const bytes: number[] = [];

  bytes.push(ESC, 0x40, ESC, 0x4d, 0x00);
  bytes.push(ESC, 0x61, 0x01);
  bytes.push(ESC, 0x45, 0x01, GS, 0x21, 0x01);
  bytes.push(...encodeLine(COMPANY));
  bytes.push(GS, 0x21, 0x00, ESC, 0x45, 0x00);
  bytes.push(...encodeLine(`ABN ${ABN}`));
  bytes.push(...encodeLine(rule));
  bytes.push(ESC, 0x45, 0x01);
  bytes.push(...encodeLine('THERMAL PRINTER TEST'));
  bytes.push(ESC, 0x45, 0x00);
  bytes.push(ESC, 0x61, 0x00);
  bytes.push(...encodeLine(`Printer: ${printerName}`));
  bytes.push(...encodeLine(`Paper width: ${settings.paperWidth} (${cols} cols)`));
  bytes.push(...encodeLine(`Printed: ${formatAuDateTime(Date.now())}`));
  bytes.push(...encodeLine(padPair('Sample currency', money(12.5), cols)));
  bytes.push(...encodeLine(rule));
  bytes.push(ESC, 0x61, 0x01);
  bytes.push(...encodeLine('Connection verified. Ready for POS.'));
  bytes.push(...encodeLine(''));
  bytes.push(...encodeLine(''));
  bytes.push(GS, 0x56, 0x42, 0x03);

  return new Uint8Array(bytes);
}

async function sendEscPosBytes(payload: Uint8Array): Promise<void> {
  if (!activeStatus.connected) {
    await tryReconnectAuthorizedPrinter();
  }

  if (activeStatus.mode === 'bluetooth') {
    if (!activeBleDevice?.gatt) {
      throw new Error('Bluetooth thermal printer is not connected.');
    }
    if (!activeBleDevice.gatt.connected || !activeBleChar) {
      activeBleChar = await resolveBleWritableCharacteristic(activeBleDevice);
    }
    const ch = activeBleChar;
    const chunkSize = 100;
    for (let offset = 0; offset < payload.length; offset += chunkSize) {
      const slice = payload.slice(offset, offset + chunkSize);
      if (ch.properties.writeWithoutResponse && ch.writeValueWithoutResponse) {
        await ch.writeValueWithoutResponse(slice);
      } else if (ch.writeValueWithResponse) {
        await ch.writeValueWithResponse(slice);
      } else if (ch.writeValue) {
        await ch.writeValue(slice);
      } else {
        throw new Error('Printer GATT characteristic does not support writing.');
      }
      await new Promise((resolve) => setTimeout(resolve, 18));
    }
    return;
  }

  if (activeStatus.mode === 'serial' && activeSerialPort) {
    if (!activeSerialPort.writable) {
      throw new Error('Serial printer port is closed. Reconnect in Printer config.');
    }
    const writer = activeSerialPort.writable.getWriter();
    try {
      await writer.write(payload);
    } finally {
      writer.releaseLock();
    }
    return;
  }

  throw new Error('No thermal printer is connected. Open Printer config to connect.');
}

export async function printReceiptThermal(
  sale: SaleTransaction,
  refunds: RefundTransaction[] = []
): Promise<void> {
  const settings = loadPrinterSettings();
  const payload = buildReceiptEscPos(sale, refunds, settings);
  await sendEscPosBytes(payload);
}

export async function printTestThermal(): Promise<void> {
  const settings = loadPrinterSettings();
  const payload = buildTestSlipEscPos(
    activeStatus.name || 'EPSON TM-m30III',
    settings
  );
  await sendEscPosBytes(payload);
}

import React, { useState } from 'react';
import { Bluetooth, Printer, Unplug, Usb } from 'lucide-react';
import {
  getPrinterCapabilities,
  type PrinterSettings,
  type PrinterStatus,
  type ThermalPaperWidth,
} from '../services/thermalPrinterService';

interface PrinterConfigModalProps {
  status: PrinterStatus;
  settings: PrinterSettings;
  onUpdateSettings: (next: PrinterSettings) => void;
  onConnectBluetooth: () => Promise<void>;
  onConnectSerial: (baudRate: number) => Promise<void>;
  onDisconnect: () => Promise<void>;
  onTestPrint: () => Promise<void>;
  onClose: () => void;
}

const BAUD_RATES = [9600, 19200, 38400, 115200];

export function PrinterConfigModal({
  status,
  settings,
  onUpdateSettings,
  onConnectBluetooth,
  onConnectSerial,
  onDisconnect,
  onTestPrint,
  onClose,
}: PrinterConfigModalProps) {
  const [busyAction, setBusyAction] = useState<
    'bluetooth' | 'serial' | 'test' | 'disconnect' | null
  >(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const capabilities = getPrinterCapabilities();

  const runAction = async (
    kind: 'bluetooth' | 'serial' | 'test' | 'disconnect',
    fn: () => Promise<void>,
    successMsg?: string
  ) => {
    setBusyAction(kind);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      await fn();
      if (successMsg) setInfoMsg(successMsg);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to complete printer action.'
      );
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0a1419]/55 flex items-center justify-center p-4 no-print"
      role="dialog"
      aria-modal="true"
      aria-label="Thermal printer configuration"
    >
      <div className="bg-white rounded-xl w-full max-w-[540px] max-h-[90vh] flex flex-col border border-[#cfd8dc] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#cfd8dc] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Printer className="w-5 h-5 text-[#0e7c66]" />
            <div>
              <h2 className="text-[20px] font-bold text-[#14232b] leading-tight">
                Thermal receipt printer
              </h2>
              <p className="text-[14px] text-[#5d6e77]">
                Epson TM-m30III &amp; ESC/POS Bluetooth setup (all clerks)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="border border-[#cfd8dc] bg-white hover:bg-slate-50 rounded-lg px-3 py-1.5 text-[14px] font-bold text-[#14232b]"
          >
            Close
          </button>
        </div>

        <div className="flex-1 overflow-auto p-5 space-y-4">
          {/* Status Card */}
          <div
            className={`rounded-lg border p-4 ${
              status.connected
                ? 'bg-[#f0f7f5] border-[#0e7c66]'
                : 'bg-[#f8fafb] border-[#cfd8dc]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-[13px] font-semibold uppercase tracking-wide text-[#5d6e77]">
                  Printer status
                </div>
                <div className="text-[18px] font-bold text-[#14232b] mt-0.5">
                  {status.connected
                    ? `Connected: ${status.name}`
                    : 'No thermal printer connected'}
                </div>
                {status.connected ? (
                  <div className="text-[14px] text-[#0e7c66] font-medium">
                    {status.details}
                  </div>
                ) : settings.lastPrinterName ? (
                  <div className="text-[14px] text-[#5d6e77]">
                    Last used on this terminal: {settings.lastPrinterName}
                  </div>
                ) : (
                  <div className="text-[14px] text-[#5d6e77]">
                    Pair your printer in device Bluetooth settings first, then search and
                    connect below.
                  </div>
                )}
              </div>

              {status.connected && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() =>
                      void runAction(
                        'test',
                        onTestPrint,
                        'Test slip sent to thermal printer.'
                      )
                    }
                    className="border border-[#0e7c66] bg-[#0e7c66] text-white hover:bg-[#0b6654] rounded-lg px-3.5 py-2 text-[14px] font-bold disabled:opacity-50"
                  >
                    {busyAction === 'test' ? 'Printing...' : 'Test print'}
                  </button>
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() =>
                      void runAction(
                        'disconnect',
                        onDisconnect,
                        'Thermal printer disconnected.'
                      )
                    }
                    className="inline-flex items-center gap-1.5 border border-[#cfd8dc] bg-white hover:bg-slate-50 rounded-lg px-3 py-2 text-[14px] font-bold text-[#b3402a] disabled:opacity-50"
                  >
                    <Unplug className="w-4 h-4" />
                    Disconnect
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Step-by-step Connect Buttons */}
          <div className="space-y-2.5">
            <div className="text-[15px] font-semibold text-[#14232b]">
              Connect printer hardware
            </div>
            <p className="text-[14px] text-[#5d6e77]">
              1. Turn on your Epson TM-m30III and pair it to this device via Bluetooth. 2.
              Click below to search nearby paired printers and bind it to this browser.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                disabled={busyAction !== null || !capabilities.bluetoothSupported}
                onClick={() =>
                  void runAction(
                    'bluetooth',
                    onConnectBluetooth,
                    'Bluetooth printer connected and ready.'
                  )
                }
                className="flex items-center justify-center gap-2 border border-[#0e7c66] bg-[#0e7c66] text-white hover:bg-[#0b6654] rounded-lg py-3 px-4 font-bold text-[15px] disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
              >
                <Bluetooth className="w-4 h-4 shrink-0" />
                <span>
                  {busyAction === 'bluetooth'
                    ? 'Searching Bluetooth...'
                    : 'Search Bluetooth printer'}
                </span>
              </button>

              <button
                type="button"
                disabled={busyAction !== null || !capabilities.serialSupported}
                onClick={() =>
                  void runAction(
                    'serial',
                    () => onConnectSerial(settings.baudRate),
                    'Bluetooth Serial printer port connected.'
                  )
                }
                className="flex items-center justify-center gap-2 border border-[#cfd8dc] bg-white text-[#14232b] hover:bg-slate-50 rounded-lg py-3 px-4 font-bold text-[15px] disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
              >
                <Usb className="w-4 h-4 shrink-0" />
                <span>
                  {busyAction === 'serial'
                    ? 'Opening port...'
                    : 'Bluetooth Serial (COM)'}
                </span>
              </button>
            </div>

            {!capabilities.bluetoothSupported && !capabilities.serialSupported && (
              <p className="text-[14px] text-[#b3402a]">
                Direct Bluetooth / Serial device access requires Google Chrome or Microsoft
                Edge over HTTPS. You can still print via System Print on receipt dialogs.
              </p>
            )}
          </div>

          {errorMsg && (
            <div className="rounded-lg border border-[#e5c2bb] bg-[#fdf2f0] px-3.5 py-2.5 text-[14px] text-[#b3402a] font-medium">
              {errorMsg}
            </div>
          )}

          {infoMsg && (
            <div className="rounded-lg border border-[#b6dcd1] bg-[#f0f7f5] px-3.5 py-2.5 text-[14px] text-[#0e7c66] font-medium">
              {infoMsg}
            </div>
          )}

          {/* Printer Options */}
          <div className="border-t border-[#cfd8dc] pt-4 space-y-3">
            <div className="text-[15px] font-semibold text-[#14232b]">
              Receipt print preferences
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block text-[14px] text-[#5d6e77]">
                Paper width
                <select
                  value={settings.paperWidth}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      paperWidth: e.target.value as ThermalPaperWidth,
                    })
                  }
                  className="w-full mt-1 p-2.5 border border-[#cfd8dc] rounded-lg bg-white text-[#14232b] text-[15px]"
                >
                  <option value="80mm">80 mm (TM-m30III standard)</option>
                  <option value="58mm">58 mm narrow roll</option>
                </select>
              </label>

              <label className="block text-[14px] text-[#5d6e77]">
                Serial baud rate (COM mode)
                <select
                  value={settings.baudRate}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      baudRate: Number(e.target.value) || 38400,
                    })
                  }
                  className="w-full mt-1 p-2.5 border border-[#cfd8dc] rounded-lg bg-white text-[#14232b] text-[15px]"
                >
                  {BAUD_RATES.map((rate) => (
                    <option key={rate} value={rate}>
                      {rate} bps
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="flex items-center gap-2.5 text-[15px] text-[#14232b] cursor-pointer">
              <input
                type="checkbox"
                checked={settings.autoPrintOnSale}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    autoPrintOnSale: e.target.checked,
                  })
                }
                className="w-4 h-4 accent-[#0e7c66]"
              />
              <span>Auto-print receipt to thermal printer when a sale completes</span>
            </label>

            <label className="flex items-center gap-2.5 text-[15px] text-[#14232b] cursor-pointer">
              <input
                type="checkbox"
                checked={settings.openCashDrawer}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    openCashDrawer: e.target.checked,
                  })
                }
                className="w-4 h-4 accent-[#0e7c66]"
              />
              <span>Open cash drawer on receipt print (RJ12 kick pulse)</span>
            </label>
          </div>
        </div>
      </div>
    </div>
  );
}

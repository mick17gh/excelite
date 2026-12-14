-- USB device path on the print-hub computer (COM3, /dev/usb/lp0, …) for phone/tablet printing.
ALTER TABLE "branch_printer" ADD COLUMN IF NOT EXISTS "usbPath" TEXT;

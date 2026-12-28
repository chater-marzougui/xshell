export const endText = (code: number): string => (code === 0 ? "Session ended" : `Session ended with code ${code < 0 ? `0x${(code >>> 0).toString(16).toUpperCase()}` : code}`);

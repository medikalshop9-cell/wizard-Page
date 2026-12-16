import { E4 } from './model.js';
export async function directory() {
  if (!navigator.storage?.getDirectory) throw Error('This browser does not provide OPFS model storage.');
  return (await navigator.storage.getDirectory()).getDirectoryHandle('afrilearn-e4-original', { create: true });
}
export async function inspect() {
  try {
    const dir = await directory();
    const file = await (await dir.getFileHandle(E4.file)).getFile();
    let receipt = null;
    try { receipt = JSON.parse(await (await (await dir.getFileHandle('verified.json')).getFile()).text()); } catch {}
    const verified = file.size === E4.bytes && receipt?.sha256 === E4.sha256 && receipt?.bytes === file.size && receipt?.lastModified === file.lastModified;
    return { available: true, verified, bytes: file.size, receipt, file: verified ? file : null };
  } catch (error) { return { available: Boolean(navigator.storage?.getDirectory), verified: false, bytes: 0, error: error.message }; }
}

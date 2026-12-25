// Petit fichier ZIP sans compression (les PDF sont déjà compressés) : pour télécharger un mois de factures d'un coup.
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(buf) { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

/** En-têtes d'un fichier : local (devant les données) et répertoire central (en fin de ZIP). */
function headers(name, data, offset) {
  const crc = crc32(data);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(0, 8);
  local.writeUInt32LE(0, 10); local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(name.length, 26); local.writeUInt16LE(0, 28);
  const cd = Buffer.alloc(46);
  cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(20, 4); cd.writeUInt16LE(20, 6); cd.writeUInt16LE(0x0800, 8); cd.writeUInt16LE(0, 10);
  cd.writeUInt32LE(0, 12); cd.writeUInt32LE(crc, 16); cd.writeUInt32LE(data.length, 20); cd.writeUInt32LE(data.length, 24);
  cd.writeUInt16LE(name.length, 28); cd.writeUInt32LE(offset, 42);
  return { local, cd };
}
function ending(central, count, offset) {
  const cdBuf = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(count, 8); end.writeUInt16LE(count, 10);
  end.writeUInt32LE(cdBuf.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([cdBuf, end]);
}

/** files : [{ name, data: Buffer }] → Buffer du ZIP. */
function zip(files) {
  const parts = [], central = []; let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8'), h = headers(name, f.data, offset);
    parts.push(h.local, name, f.data); central.push(h.cd, name);
    offset += 30 + name.length + f.data.length;
  }
  return Buffer.concat([...parts, ending(central, files.length, offset)]);
}

/** Même ZIP, envoyé fichier par fichier : la mémoire ne contient jamais plus d'un fichier à la fois. */
async function zipTo(out, files) {
  const central = []; let offset = 0, count = 0;
  const write = async (buf) => {
    if (out.destroyed) throw new Error('téléchargement interrompu');
    if (!out.write(buf)) await new Promise((ok) => { const done = () => { out.off('drain', done); out.off('close', done); ok(); }; out.on('drain', done); out.on('close', done); });
  };
  for await (const f of files) {
    const name = Buffer.from(f.name, 'utf8'), h = headers(name, f.data, offset);
    await write(h.local); await write(name); await write(f.data);
    central.push(h.cd, name); count++;
    offset += 30 + name.length + f.data.length;
  }
  out.end(ending(central, count, offset));
}

module.exports = { zip, zipTo, crc32 };

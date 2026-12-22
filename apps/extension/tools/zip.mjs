import { crc32 } from 'node:zlib'

export function storedZip(entries) {
  let offset = 0
  const local = []
  const central = []
  for (const [name, bytes] of entries) {
    const filename = Buffer.from(name, 'ascii')
    const checksum = crc32(bytes)
    const header = Buffer.alloc(30)
    header.writeUInt32LE(0x04034b50, 0)
    header.writeUInt16LE(20, 4)
    header.writeUInt16LE(0x21, 12) // Fixed DOS date: 1980-01-01.
    header.writeUInt32LE(checksum, 14)
    header.writeUInt32LE(bytes.length, 18)
    header.writeUInt32LE(bytes.length, 22)
    header.writeUInt16LE(filename.length, 26)
    local.push(header, filename, bytes)

    const directory = Buffer.alloc(46)
    directory.writeUInt32LE(0x02014b50, 0)
    directory.writeUInt16LE(20, 4)
    directory.writeUInt16LE(20, 6)
    directory.writeUInt16LE(0x21, 14)
    directory.writeUInt32LE(checksum, 16)
    directory.writeUInt32LE(bytes.length, 20)
    directory.writeUInt32LE(bytes.length, 24)
    directory.writeUInt16LE(filename.length, 28)
    directory.writeUInt32LE(offset, 42)
    central.push(directory, filename)
    offset += header.length + filename.length + bytes.length
  }
  const index = Buffer.concat(central)
  const trailer = Buffer.alloc(22)
  trailer.writeUInt32LE(0x06054b50, 0)
  trailer.writeUInt16LE(entries.length, 8)
  trailer.writeUInt16LE(entries.length, 10)
  trailer.writeUInt32LE(index.length, 12)
  trailer.writeUInt32LE(offset, 16)
  return Buffer.concat([...local, index, trailer])
}

import { UnprocessableEntityException } from '@nestjs/common';
import type { FileProcessingHooks } from 'nestjs-file-processing';
import { connect } from 'node:net';
import type { Readable } from 'node:stream';

// Streams a file to clamd with the INSTREAM command.
// Protocol: https://docs.clamav.net/manual/Usage/Scanning.html#clamd
export function scanWithClamd(
  file: Readable,
  { host = '127.0.0.1', port = 3310, timeoutMs = 30_000 } = {},
): Promise<{ infected: boolean; signature?: string }> {
  return new Promise((resolve, reject) => {
    const socket = connect({ host, port });
    const replies: Buffer[] = [];
    socket.setTimeout(timeoutMs, () => socket.destroy(new Error('clamd timed out')));
    socket.on('error', reject);
    socket.on('data', (chunk) => replies.push(chunk));
    socket.on('end', () => {
      const reply = Buffer.concat(replies).toString('utf8').replace(/\0/g, '').trim();
      const found = /^stream: (.+) FOUND$/.exec(reply);
      if (found) resolve({ infected: true, signature: found[1] });
      else if (reply === 'stream: OK') resolve({ infected: false });
      else reject(new Error(`Unexpected clamd reply: ${reply}`));
    });

    socket.write('zINSTREAM\0');
    file.on('data', (chunk: Buffer) => {
      const size = Buffer.alloc(4);
      size.writeUInt32BE(chunk.length);
      socket.write(size);
      socket.write(chunk);
    });
    file.on('end', () => socket.write(Buffer.alloc(4)));
    file.on('error', (err) => socket.destroy(err));
  });
}

export function clamavHook(options: { host?: string; port?: number }): FileProcessingHooks {
  return {
    async afterStore(file, { storage }) {
      const { body } = await storage.get(file.key);
      const result = await scanWithClamd(body, options);
      if (result.infected) {
        throw new UnprocessableEntityException(`File rejected by virus scan: ${result.signature}`);
      }
    },
  };
}

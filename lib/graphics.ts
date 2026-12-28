// How much graphics memory this computer has. Only NVIDIA's own tool is asked;
// without it the answer is that we don't know.
import { execFile } from "node:child_process";
import { hostname, networkInterfaces } from "node:os";

let total: Promise<number | undefined> | undefined;

const read = () =>
  new Promise<number | undefined>((resolve) => {
    execFile("nvidia-smi", ["--query-gpu=memory.total", "--format=csv,noheader,nounits"], { timeout: 4000, windowsHide: true }, (error, out) => {
      const mebibytes = error ? 0 : out.split("\n").reduce((sum, line) => sum + (parseInt(line) || 0), 0);
      resolve(mebibytes ? mebibytes * 1024 * 1024 : undefined);
    });
  });

// Says nothing about a server that runs on some other computer
export function graphicsBytesAt(url: string): Promise<number | undefined> {
  const { hostname: host } = new URL(url);
  const here = ["localhost", "127.0.0.1", "[::1]", hostname().toLowerCase(), ...Object.values(networkInterfaces()).flatMap((all) => all?.map((a) => a.address) ?? [])];
  return here.includes(host) ? (total ??= read()) : Promise.resolve(undefined);
}

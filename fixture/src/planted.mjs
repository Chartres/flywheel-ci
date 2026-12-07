// Planted for the self-test: Semgrep must report this (report-only). Not imported anywhere.
import { exec } from 'node:child_process';
export function list(dir) {
  exec('ls ' + dir);
  return eval(dir);
}

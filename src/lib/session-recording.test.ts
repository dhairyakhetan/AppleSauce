import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createRecordingController } from './session-recording';

function setup() {
  const inject = vi.fn();
  const command = vi.fn();
  return { inject, command, controller: createRecordingController({ inject, command }) };
}

describe('recording controller', () => {
  it('starts on a public page, once', () => {
    const { controller, inject, command } = setup();
    controller.update('/');
    controller.update('/past-papers');
    expect(inject).toHaveBeenCalledTimes(1);
    expect(command).not.toHaveBeenCalled();
  });

  it.each(['/checker', '/checker/help', '/hod', '/hod/pipeline', '/admin', '/admin/library/x', '/teacher-review', '/games/write'])(
    'never starts on the staff screen %s',
    (path) => {
      const { controller, inject } = setup();
      controller.update(path);
      expect(inject).not.toHaveBeenCalled();
    },
  );

  it('stops when the visitor moves into a staff screen, and starts again on the way back', () => {
    const { controller, inject, command } = setup();
    controller.update('/');
    controller.update('/hod');
    expect(command).toHaveBeenLastCalledWith('stop');
    controller.update('/hod/pipeline');
    expect(command).toHaveBeenCalledTimes(1);
    controller.update('/about');
    expect(command).toHaveBeenLastCalledWith('start');
    expect(inject).toHaveBeenCalledTimes(1);
  });

  it('loads the tag later when the first page was a staff screen', () => {
    const { controller, inject, command } = setup();
    controller.update('/admin');
    controller.update('/');
    expect(inject).toHaveBeenCalledTimes(1);
    expect(command).not.toHaveBeenCalled();
  });
});

describe('index.html', () => {
  it('no longer starts the recording tag on every address', () => {
    const html = readFileSync(resolve(__dirname, '../../index.html'), 'utf8');
    expect(html).not.toMatch(/clarity\.ms\/tag/);
  });
});

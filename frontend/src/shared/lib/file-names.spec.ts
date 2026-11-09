import { describe, expect, it } from 'vitest';
import { checkFileName, fileNameProblem, hasHiddenActiveExtension } from './file-names';

const IMAGES = ['jpg', 'jpeg', 'png'];

describe('upload file names', () => {
  it('accepts a name ending in an allowed extension, in any case', () => {
    expect(fileNameProblem('logo.png', IMAGES)).toBeNull();
    expect(fileNameProblem('LOGO.JPG', IMAGES)).toBeNull();
    // Dots that are not extensions of anything executable are fine.
    expect(fileNameProblem('IMG_2026.11.09.jpeg', IMAGES)).toBeNull();
    expect(fileNameProblem('nibbank.com.et.png', IMAGES)).toBeNull();
  });

  it('refuses an executable or markup extension hidden before an allowed one', () => {
    for (const name of [
      'test.php.jpg',
      'shell.PHTML.png',
      'x.aspx.jpeg',
      'page.html.png',
      'a.svg.jpg',
    ]) {
      expect(fileNameProblem(name, IMAGES), name).toBe('double-extension');
      expect(hasHiddenActiveExtension(name), name).toBe(true);
    }
    expect(checkFileName('test.php.jpg', IMAGES)).toContain('more than one file extension');
  });

  it('refuses a name whose last extension is not allowed, or that has none', () => {
    expect(fileNameProblem('test.jpg.php', IMAGES)).toBe('extension');
    expect(fileNameProblem('report.pdf', IMAGES)).toBe('extension');
    expect(fileNameProblem('noextension', IMAGES)).toBe('extension');
    expect(fileNameProblem('logo.', IMAGES)).toBe('extension');
  });

  it('judges the file name, not a path in front of it', () => {
    expect(fileNameProblem('C:\\shell.php\\logo.png', IMAGES)).toBeNull();
    expect(hasHiddenActiveExtension('uploads/x.php/logo.png')).toBe(false);
  });
});

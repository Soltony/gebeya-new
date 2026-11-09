/**
 * File-name checks for upload pickers. They spare the user a round trip; the
 * server checks every upload again (name and content) and is the authority.
 */

/**
 * Extensions of files that run or render as active content somewhere (server
 * scripts, executables, markup). A name carrying one before its last dot, as
 * in "invoice.php.jpg", is refused even though ".jpg" is allowed.
 */
const ACTIVE_EXTENSIONS = new Set(
  [
    'php php3 php4 php5 php7 php8 phtml pht phar phps asp aspx ascx ashx asmx axd cer asa',
    'jsp jspx jsw jsv jspf cfm cfml cgi pl py pyc rb sh bash zsh ksh csh ps1 psm1 psd1',
    'bat cmd exe dll msi msp scr pif vb vbs vbe js mjs cjs jse wsf wsh wsc hta jar war',
    'html htm xhtml shtml shtm stm svg svgz xml xsl xslt swf lnk reg cpl scf htaccess',
  ]
    .join(' ')
    .split(' '),
);

export type FileNameProblem = 'extension' | 'double-extension';

/** The extensions of a name, lower-case, after its base ("a.tar.gz" → ["tar", "gz"]). */
function extensionsOf(name: string): string[] {
  const base = name.split(/[\\/]/).pop() ?? '';
  return base.toLowerCase().split('.').slice(1);
}

/** Whether an executable/script extension hides in front of the last one ("a.php.jpg"). */
export function hasHiddenActiveExtension(name: string): boolean {
  return extensionsOf(name)
    .slice(0, -1)
    .some((ext) => ACTIVE_EXTENSIONS.has(ext));
}

/**
 * What is wrong with an upload's name, if anything: its last extension is not
 * one of `allowed` (given without dots), or an executable/script extension
 * hides in front of it.
 */
export function fileNameProblem(name: string, allowed: readonly string[]): FileNameProblem | null {
  const last = extensionsOf(name).at(-1);
  if (!last || !allowed.some((ext) => ext.toLowerCase() === last)) return 'extension';
  return hasHiddenActiveExtension(name) ? 'double-extension' : null;
}

/** A message for the user about a refused name. */
export function fileNameMessage(
  name: string,
  problem: FileNameProblem,
  allowed: readonly string[],
) {
  const list = allowed.map((ext) => ext.toUpperCase()).join(', ');
  return problem === 'double-extension'
    ? `"${name}" has more than one file extension. Rename the file so it ends in a single ${list} extension.`
    : `"${name}" is not an allowed file. Choose a ${list} file.`;
}

/** The refusal message for a name, or null when it is acceptable. */
export function checkFileName(name: string, allowed: readonly string[]): string | null {
  const problem = fileNameProblem(name, allowed);
  return problem ? fileNameMessage(name, problem, allowed) : null;
}

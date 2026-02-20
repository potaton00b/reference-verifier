import chalk from 'chalk';

export type OutputType = 'header' | 'success' | 'error' | 'info' | 'warning';

/**
 * Format output with color styling
 * @param text Text to format
 * @param type Output type
 * @returns Formatted text
 */
export function formatOutput(text: string, type: OutputType): string {
  switch (type) {
    case 'header':
      return chalk.bold.blue(text);
    case 'success':
      return chalk.green(text);
    case 'error':
      return chalk.red(text);
    case 'info':
      return chalk.cyan(text);
    case 'warning':
      return chalk.yellow(text);
    default:
      return text;
  }
}

/**
 * Display timing information
 * @param duration Duration in milliseconds
 * @returns Formatted timing string
 */
export function displayTiming(duration: number): string {
  const color = duration < 1000 ? chalk.green : duration < 3000 ? chalk.yellow : chalk.red;
  return color(`${duration}ms`);
}

/**
 * Display text preview
 * @param text Text to preview
 * @param length Maximum length (default 500)
 * @returns Formatted preview
 */
export function displayTextPreview(text: string | null, length: number = 500): string {
  if (!text) {
    return chalk.gray('(no text)');
  }

  const preview = text.substring(0, length);
  const truncated = text.length > length;
  return chalk.gray(preview + (truncated ? '...' : ''));
}

/**
 * Display character count with formatting
 * @param count Character count
 * @returns Formatted count
 */
export function displayCharCount(count: number): string {
  const formatted = count.toLocaleString();
  if (count === 0) return chalk.red(`${formatted} chars`);
  if (count < 500) return chalk.yellow(`${formatted} chars`);
  if (count < 2000) return chalk.cyan(`${formatted} chars`);
  return chalk.green(`${formatted} chars`);
}

export interface WaterfallResult {
  source: string;
  success: boolean;
  duration: number;
  textLength: number | null;
  error?: string;
}

/**
 * Display waterfall results as a formatted table
 * @param results Array of waterfall results
 */
export function displayWaterfallResults(results: WaterfallResult[]): void {
  console.log('\n' + chalk.bold.blue('=== Waterfall Results ==='));

  results.forEach((result, index) => {
    const number = chalk.gray(`[${index + 1}/${results.length}]`);
    const source = chalk.bold(result.source.padEnd(15));
    const status = result.success
      ? chalk.green('✓ SUCCESS')
      : chalk.red('✗ FAILED');
    const timing = displayTiming(result.duration);
    const chars = result.textLength !== null
      ? displayCharCount(result.textLength)
      : chalk.gray('N/A');

    console.log(`${number} ${source} ${status}  ${timing}  ${chars}`);

    if (result.error && !result.success) {
      console.log(chalk.gray(`    Error: ${result.error}`));
    }
  });
}

/**
 * Display a section header
 * @param title Section title
 */
export function displayHeader(title: string): void {
  console.log('\n' + chalk.bold.blue('='.repeat(60)));
  console.log(chalk.bold.blue(title));
  console.log(chalk.bold.blue('='.repeat(60)));
}

/**
 * Display a summary table
 * @param data Key-value pairs to display
 */
export function displaySummary(data: Record<string, string | number>): void {
  console.log('\n' + chalk.bold('Summary:'));
  Object.entries(data).forEach(([key, value]) => {
    console.log(`  ${chalk.cyan(key + ':')} ${value}`);
  });
}

/**
 * Display a spinner message (for async operations)
 * @param message Message to display
 */
export function displaySpinner(message: string): void {
  process.stdout.write(chalk.cyan('⠋ ') + message + '...');
}

/**
 * Clear the spinner line
 */
export function clearSpinner(): void {
  process.stdout.write('\r\x1b[K');
}

/**
 * Display success with checkmark
 * @param message Success message
 */
export function displaySuccess(message: string): void {
  console.log(chalk.green('✓ ') + message);
}

/**
 * Display error with X mark
 * @param message Error message
 */
export function displayError(message: string): void {
  console.log(chalk.red('✗ ') + message);
}

/**
 * Display info with i mark
 * @param message Info message
 */
export function displayInfo(message: string): void {
  console.log(chalk.cyan('ℹ ') + message);
}

/**
 * Display warning with warning sign
 * @param message Warning message
 */
export function displayWarning(message: string): void {
  console.log(chalk.yellow('⚠ ') + message);
}

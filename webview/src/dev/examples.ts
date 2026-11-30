// Dev only: pull the sample files in /examples so the viewer can be tried without picking files.
// This module is imported behind import.meta.env.DEV and is left out of production builds.
const exampleUrls = import.meta.glob('/examples/*', { query: '?url', import: 'default' }) as Record<string, () => Promise<string>>;

export async function loadExamples(): Promise<File[]> {
  return Promise.all(Object.entries(exampleUrls).map(async ([path, load]) => {
    const response = await fetch(await load());
    const name = decodeURIComponent(path.slice(path.lastIndexOf('/') + 1));
    return new File([await response.arrayBuffer()], name);
  }));
}

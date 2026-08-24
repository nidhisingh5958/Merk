import { buildFileIndex, resolveTypeScriptImport } from '../src/dependencies/resolver.ts';

const files = new Set([
  'src/components/Button.tsx',
  'src/utils/index.ts',
  'package.json',
]);

console.log('1:', resolveTypeScriptImport('src/App.tsx', './components/Button', files));
console.log('2:', resolveTypeScriptImport('src/App.tsx', '@/components/Button', files));
console.log('3:', resolveTypeScriptImport('src/App.tsx', 'components/Button', files));
console.log('4:', resolveTypeScriptImport('src/App.tsx', 'react', files));

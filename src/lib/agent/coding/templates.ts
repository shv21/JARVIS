/**
 * Runnable starter templates for project_create.
 * Each template returns a map of relative path -> file content.
 */

const NEXT_APP = (name: string): Record<string, string> => ({
  'package.json': JSON.stringify(
    {
      name,
      version: '0.1.0',
      private: true,
      scripts: { dev: 'next dev', build: 'next build', start: 'next start' },
      dependencies: { next: '^15.1.0', react: '^19.0.0', 'react-dom': '^19.0.0' },
    },
    null,
    2
  ),
  'next.config.mjs': 'const nextConfig = {};\nexport default nextConfig;\n',
  'jsconfig.json': JSON.stringify({ compilerOptions: { paths: { '@/*': ['./*'] } } }, null, 2),
  'app/layout.jsx': `export const metadata = { title: '${name}' };

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
`,
  'app/page.jsx': `export default function Home() {
  return (
    <main style={{ fontFamily: 'system-ui', padding: 40 }}>
      <h1>${name}</h1>
      <p>Edit app/page.jsx to get started.</p>
    </main>
  );
}
`,
  'README.md': `# ${name}\n\nNext.js starter.\n\n\`\`\`bash\nnpm install\nnpm run dev\n\`\`\`\n`,
});

const REACT_APP = (name: string): Record<string, string> => ({
  'package.json': JSON.stringify(
    {
      name,
      version: '0.1.0',
      private: true,
      type: 'module',
      scripts: { dev: 'vite', build: 'vite build', preview: 'vite preview' },
      dependencies: { react: '^19.0.0', 'react-dom': '^19.0.0' },
      devDependencies: { '@vitejs/plugin-react': '^4.3.4', vite: '^6.0.0' },
    },
    null,
    2
  ),
  'vite.config.js': `import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({ plugins: [react()] });
`,
  'index.html': `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${name}</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.jsx"></script>
  </body>
</html>
`,
  'src/main.jsx': `import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles.css';

createRoot(document.getElementById('root')).render(<React.StrictMode><App /></React.StrictMode>);
`,
  'src/App.jsx': `import { useState } from 'react';

export default function App() {
  const [count, setCount] = useState(0);
  return (
    <main className="app">
      <h1>${name}</h1>
      <button onClick={() => setCount((c) => c + 1)}>Clicked {count} times</button>
    </main>
  );
}
`,
  'src/styles.css': `body { margin: 0; font-family: system-ui, sans-serif; background: #0f172a; color: #e2e8f0; }
.app { max-width: 720px; margin: 80px auto; padding: 0 20px; }
button { border: 0; border-radius: 8px; padding: 8px 14px; background: #38bdf8; color: #082f49; font-weight: 600; cursor: pointer; }
`,
  'README.md': `# ${name}\n\nReact + Vite starter.\n\n\`\`\`bash\nnpm install\nnpm run dev\n\`\`\`\n`,
});

const EXPRESS_API = (name: string): Record<string, string> => ({
  'package.json': JSON.stringify(
    {
      name,
      version: '0.1.0',
      private: true,
      type: 'module',
      scripts: { start: 'node src/index.js', dev: 'node --watch src/index.js' },
      dependencies: { express: '^4.21.0' },
    },
    null,
    2
  ),
  'src/index.js': `import express from 'express';

const app = express();
app.use(express.json());

const items = [];
let nextId = 1;

app.get('/health', (_req, res) => res.json({ ok: true }));

app.get('/api/items', (_req, res) => res.json({ items }));

app.post('/api/items', (req, res) => {
  const { title } = req.body || {};
  if (!title || typeof title !== 'string') {
    return res.status(400).json({ error: 'title is required' });
  }
  const item = { id: nextId++, title, done: false, createdAt: new Date().toISOString() };
  items.push(item);
  return res.status(201).json({ item });
});

app.patch('/api/items/:id', (req, res) => {
  const item = items.find((i) => i.id === Number(req.params.id));
  if (!item) return res.status(404).json({ error: 'not found' });
  if (typeof req.body?.done === 'boolean') item.done = req.body.done;
  return res.json({ item });
});

app.delete('/api/items/:id', (req, res) => {
  const idx = items.findIndex((i) => i.id === Number(req.params.id));
  if (idx === -1) return res.status(404).json({ error: 'not found' });
  const [removed] = items.splice(idx, 1);
  return res.json({ item: removed });
});

const port = process.env.PORT || 4000;
app.listen(port, () => console.log(\`${name} API listening on http://localhost:\${port}\`));
`,
  'README.md': `# ${name}\n\nExpress REST API starter (in-memory items).\n\n\`\`\`bash\nnpm install\nnpm start\n# GET  /api/items\n# POST /api/items  { "title": "Study" }\n\`\`\`\n`,
});

const FASTAPI_APP = (name: string): Record<string, string> => ({
  'requirements.txt': 'fastapi\nuvicorn\n',
  'main.py': `from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

app = FastAPI(title="${name}")

items: list[dict] = []
next_id = 1


class ItemIn(BaseModel):
    title: str


@app.get("/health")
def health():
    return {"ok": True}


@app.get("/api/items")
def list_items():
    return {"items": items}


@app.post("/api/items", status_code=201)
def add_item(payload: ItemIn):
    global next_id
    item = {"id": next_id, "title": payload.title, "done": False}
    next_id += 1
    items.append(item)
    return {"item": item}


@app.delete("/api/items/{item_id}")
def delete_item(item_id: int):
    for i, item in enumerate(items):
        if item["id"] == item_id:
            return {"item": items.pop(i)}
    raise HTTPException(status_code=404, detail="not found")
`,
  'README.md': `# ${name}\n\nFastAPI starter.\n\n\`\`\`bash\npython -m pip install -r requirements.txt\nuvicorn main:app --reload\n# docs at http://127.0.0.1:8000/docs\n\`\`\`\n`,
});

export type ProjectTemplate = 'portfolio' | 'static' | 'node-cli' | 'next-app' | 'react-app' | 'express-api' | 'fastapi';

export const PROJECT_TEMPLATE_NAMES: ProjectTemplate[] = [
  'portfolio',
  'static',
  'node-cli',
  'next-app',
  'react-app',
  'express-api',
  'fastapi',
];

export function buildTemplateFiles(template: ProjectTemplate, name: string): Record<string, string> | null {
  switch (template) {
    case 'next-app':
      return NEXT_APP(name);
    case 'react-app':
      return REACT_APP(name);
    case 'express-api':
      return EXPRESS_API(name);
    case 'fastapi':
      return FASTAPI_APP(name);
    default:
      return null; // handled by the original inline templates
  }
}

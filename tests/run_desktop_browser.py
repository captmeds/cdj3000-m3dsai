"""Run original focused assertions in an installed desktop browser.

Selection changes only the engine loop; original assert nodes remain identical.
Firefox uses native Selenium/WebDriver BiDi, not Playwright's patched Firefox.
"""
import argparse, ast, os, pathlib, runpy, shutil, sys
root = pathlib.Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--browser', choices=['chrome', 'edge', 'firefox'], required=True)
parser.add_argument('--test', choices=['quality', 'hardware', 'power'], required=True)
parser.add_argument('--executable', help='Installed browser executable; otherwise use normal OS discovery')
args = parser.parse_args()
files = {'quality':'e2e_app_quality.py', 'hardware':'e2e_hardware_surface.py', 'power':'e2e_app_power_generation.py'}
os.environ.setdefault('APP_URL', 'http://127.0.0.1:8766/index.html')
if args.browser == 'firefox':
    if args.executable: os.environ['FIREFOX'] = args.executable
    print('Native Firefox; unchanged original assertions', flush=True)
    sys.argv = [str(root/'tests/desktop_firefox.py'), files[args.test]]
    runpy.run_path(sys.argv[0], run_name='__main__')
    raise SystemExit(0)
program_files = [os.environ.get(k, '') for k in ['PROGRAMFILES', 'PROGRAMFILES(X86)', 'LOCALAPPDATA']]
relative = 'Google/Chrome/Application/chrome.exe' if args.browser == 'chrome' else 'Microsoft/Edge/Application/msedge.exe'
candidates = [pathlib.Path(p)/relative for p in program_files if p]
candidates += [pathlib.Path('/Applications')/('Google Chrome.app/Contents/MacOS/Google Chrome' if args.browser == 'chrome' else 'Microsoft Edge.app/Contents/MacOS/Microsoft Edge')]
binary = args.executable or next((str(p) for p in candidates if p.exists()), None) or shutil.which('google-chrome' if args.browser == 'chrome' else 'microsoft-edge')
if not binary: raise SystemExit('Browser not found; pass --executable')
os.environ['CHROME'] = binary
sys.path.insert(0, str(root/'tests'))
class Select(ast.NodeTransformer):
    def visit_For(self, node):
        self.generic_visit(node)
        if isinstance(node.target, ast.Name) and node.target.id == 'name' and isinstance(node.iter, ast.List):
            node.iter = ast.List(elts=[ast.Constant('chromium')], ctx=ast.Load())
        return node
path = root/'tests'/files[args.test]
tree = ast.parse(path.read_text(), filename=str(path))
before = [ast.dump(n) for n in ast.walk(tree) if isinstance(n, ast.Assert)]
tree = ast.fix_missing_locations(Select().visit(tree))
assert before == [ast.dump(n) for n in ast.walk(tree) if isinstance(n, ast.Assert)], 'Desktop selection changed an assertion'
print('Native', args.browser, binary, path.name, flush=True)
exec(compile(tree, str(path), 'exec'), {'__name__':'__main__', '__file__':str(path)})

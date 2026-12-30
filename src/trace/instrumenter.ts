import * as acorn from 'acorn';
import { generate } from 'astring';
import type { InstrumentResult } from '../core/compiler';
import type { FrameId } from '../types';

type AstNode = Record<string, any> & {
  type: string;
  loc?: { start: { line: number; column: number } };
};

const MAX_INSTRUMENT_CHARS = 120_000;
const MAX_AST_NODES = 12_000;
const MAX_TRANSFORM_MS = 300;

const SUPPORTED_MEMBER_ASSIGN_OPS = new Set([
  '=',
  '+=',
  '-=',
  '*=',
  '/=',
  '%=',
  '**=',
  '|=',
  '&=',
  '^=',
  '<<=',
  '>>=',
  '>>>=',
]);

function lit(value: string | number | boolean | null): AstNode {
  return { type: 'Literal', value };
}

function ident(name: string): AstNode {
  return { type: 'Identifier', name };
}

function member(obj: AstNode, prop: AstNode, computed = false): AstNode {
  return { type: 'MemberExpression', object: obj, property: prop, computed, optional: false };
}

function call(callee: AstNode, args: AstNode[]): AstNode {
  return { type: 'CallExpression', callee, arguments: args, optional: false };
}

function traceCall(method: string, args: AstNode[]): AstNode {
  return call(member(ident('__LE_T'), ident(method)), args);
}

function lineOf(node: AstNode): number {
  return node.loc?.start?.line ?? 1;
}

function formatMemberLabel(node: AstNode): string {
  if (node.type === 'Identifier') return node.name;
  if (node.type === 'ThisExpression') return 'this';
  if (node.type === 'MemberExpression') {
    const objStr = formatMemberLabel(node.object);
    if (node.computed) {
      if (node.property.type === 'Literal') return `${objStr}[${JSON.stringify(node.property.value)}]`;
      if (node.property.type === 'Identifier') return `${objStr}[${node.property.name}]`;
      return `${objStr}[...]`;
    }
    return `${objStr}.${node.property.name || '?'}`;
  }
  return 'obj';
}

function extractPatternIdentifiers(pattern: AstNode, out: string[] = []): string[] {
  if (!pattern) return out;
  switch (pattern.type) {
    case 'Identifier':
      out.push(pattern.name);
      break;
    case 'AssignmentPattern':
      extractPatternIdentifiers(pattern.left, out);
      break;
    case 'RestElement':
      extractPatternIdentifiers(pattern.argument, out);
      break;
    case 'ArrayPattern':
      for (const el of pattern.elements || []) {
        if (el) extractPatternIdentifiers(el, out);
      }
      break;
    case 'ObjectPattern':
      for (const prop of pattern.properties || []) {
        if (prop.type === 'RestElement') extractPatternIdentifiers(prop.argument, out);
        else extractPatternIdentifiers(prop.value, out);
      }
      break;
  }
  return out;
}

function buildSafePrevExpr(varName: string): AstNode {
  return {
    type: 'ConditionalExpression',
    test: {
      type: 'BinaryExpression',
      operator: '<',
      left: {
        type: 'UnaryExpression',
        operator: 'typeof',
        prefix: true,
        argument: ident(varName),
      },
      right: lit('u'),
    },
    consequent: ident(varName),
    alternate: {
      type: 'UnaryExpression',
      operator: 'void',
      prefix: true,
      argument: lit(0),
    },
  };
}

function buildParamSnapshotArray(params: AstNode[]): AstNode {
  const elements: AstNode[] = [];
  for (const p of params) {
    if (p.type === 'Identifier') {
      elements.push(ident(p.name));
    } else if (p.type === 'AssignmentPattern' && p.left?.type === 'Identifier') {
      elements.push(ident(p.left.name));
    } else if (p.type === 'RestElement' && p.argument?.type === 'Identifier') {
      elements.push(ident(p.argument.name));
    } else {
      const names = extractPatternIdentifiers(p);
      if (names.length === 1) {
        elements.push(ident(names[0]));
      } else if (names.length > 1) {
        elements.push({
          type: 'ObjectExpression',
          properties: names.map((n) => ({
            type: 'Property',
            key: ident(n),
            value: ident(n),
            kind: 'init',
            method: false,
            shorthand: true,
            computed: false,
          })),
        });
      }
    }
  }
  return { type: 'ArrayExpression', elements };
}

export interface InstrumentMeta {
  fileName: string;
  fileId: string;
  isModule: boolean;
  frameId: FrameId;
  traceWrites?: boolean;
}

/**
 * Instruments JavaScript / ES Module source code via acorn + astring.
 * Anti-freeze guards:
 * - Skips oversized files (>120 KB), excessive AST complexity (>12,000 nodes), or slow transforms (>300 ms).
 * - Skips `for (...; ...; update)` loop-counter updates to avoid hot-loop overhead.
 * - Supports `traceWrites: false` (Calls-only lightweight mode).
 */
export function instrumentJavaScript(code: string, meta: InstrumentMeta): InstrumentResult {
  if (!code.trim()) return { code };

  if (code.length > MAX_INSTRUMENT_CHARS) {
    return {
      code,
      warning: `Trace auto-skipped for ${meta.fileName} (${Math.round(code.length / 1024)}KB > ${Math.round(MAX_INSTRUMENT_CHARS / 1024)}KB limit to prevent freeze)`,
    };
  }

  const traceWrites = meta.traceWrites !== false;
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();

  let ast: AstNode;
  try {
    ast = acorn.parse(code, {
      ecmaVersion: 'latest',
      sourceType: meta.isModule ? 'module' : 'script',
      locations: true,
      allowHashBang: true,
    }) as unknown as AstNode;
  } catch (err) {
    return {
      code,
      warning: `Trace skipped for ${meta.fileName} (parse error): ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  let uid = 0;
  let visitedNodes = 0;
  const nextUid = () => ++uid;

  function checkBudget(): void {
    visitedNodes++;
    if (visitedNodes > MAX_AST_NODES) {
      throw new Error(`AST complexity limit exceeded (${MAX_AST_NODES} nodes)`);
    }
    if ((visitedNodes & 511) === 0) {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (now - startedAt > MAX_TRANSFORM_MS) {
        throw new Error(`AST transform time budget exceeded (${MAX_TRANSFORM_MS}ms)`);
      }
    }
  }

  function transformStatementList(stmts: AstNode[], retVarName: string | null): AstNode[] {
    const out: AstNode[] = [];
    for (const stmt of stmts) {
      const transformed = transformNode(stmt, retVarName, null);
      out.push(transformed);

      if (traceWrites && stmt.type === 'VariableDeclaration') {
        const line = lineOf(stmt);
        for (const decl of stmt.declarations || []) {
          if (!decl.init) continue;
          const names = extractPatternIdentifiers(decl.id);
          for (const name of names) {
            if (name.startsWith('__le_')) continue;
            out.push({
              type: 'ExpressionStatement',
              expression: traceCall('wr', [
                lit(name),
                lit(meta.fileName),
                lit(meta.fileId),
                lit(line),
                { type: 'UnaryExpression', operator: 'void', prefix: true, argument: lit(0) },
                ident(name),
              ]),
            });
          }
        }
      }
    }
    return out;
  }

  function wrapFunctionBody(fnNode: AstNode, inferredName: string | null, isConstructor: boolean): void {
    const line = lineOf(fnNode);
    const fnName =
      fnNode.id?.name ||
      inferredName ||
      (fnNode.type === 'ArrowFunctionExpression' ? `arrow@L${line}` : `fn@L${line}`);

    const idNum = nextUid();
    const callIdVar = `__le_c${idNum}`;
    const retVar = `__le_r${idNum}`;
    const errVar = `__le_e${idNum}`;
    const isGenerator = Boolean(fnNode.generator);

    let bodyStmts: AstNode[];
    if (fnNode.body.type === 'BlockStatement') {
      const activeRetVar = isGenerator || isConstructor ? null : retVar;
      bodyStmts = transformStatementList(fnNode.body.body, activeRetVar);
    } else {
      const expr = transformNode(fnNode.body, null, null);
      fnNode.expression = false;
      bodyStmts = [
        {
          type: 'ReturnStatement',
          argument: isGenerator
            ? expr
            : {
                type: 'AssignmentExpression',
                operator: '=',
                left: ident(retVar),
                right: expr,
              },
        },
      ];
    }

    if (Array.isArray(fnNode.params)) {
      fnNode.params = fnNode.params.map((p: AstNode) => {
        if (p.type === 'AssignmentPattern') {
          p.right = transformNode(p.right, null, null);
        }
        return p;
      });
    }

    const enterDecl: AstNode = {
      type: 'VariableDeclaration',
      kind: 'const',
      declarations: [
        {
          type: 'VariableDeclarator',
          id: ident(callIdVar),
          init: traceCall('en', [
            lit(fnName),
            lit(meta.fileName),
            lit(meta.fileId),
            lit(line),
            buildParamSnapshotArray(fnNode.params || []),
          ]),
        },
      ],
    };

    const retDecl: AstNode = {
      type: 'VariableDeclaration',
      kind: 'let',
      declarations: [{ type: 'VariableDeclarator', id: ident(retVar), init: null }],
    };

    const tryStmt: AstNode = {
      type: 'TryStatement',
      block: { type: 'BlockStatement', body: bodyStmts },
      handler: {
        type: 'CatchClause',
        param: ident(errVar),
        body: {
          type: 'BlockStatement',
          body: [
            {
              type: 'ExpressionStatement',
              expression: traceCall('er', [ident(callIdVar), ident(errVar)]),
            },
            { type: 'ThrowStatement', argument: ident(errVar) },
          ],
        },
      },
      finalizer: {
        type: 'BlockStatement',
        body: [
          {
            type: 'ExpressionStatement',
            expression: traceCall('ex', [
              ident(callIdVar),
              isGenerator || isConstructor
                ? { type: 'UnaryExpression', operator: 'void', prefix: true, argument: lit(0) }
                : ident(retVar),
            ]),
          },
        ],
      },
    };

    const newBody: AstNode[] = [enterDecl];
    if (!isGenerator && !isConstructor) {
      newBody.push(retDecl);
    }
    newBody.push(tryStmt);

    fnNode.body = { type: 'BlockStatement', body: newBody };
  }

  function transformNode(
    node: AstNode | null | undefined,
    retVarName: string | null,
    inferredName: string | null,
  ): any {
    if (!node || typeof node !== 'object') return node;
    checkBudget();

    switch (node.type) {
      case 'Program':
        node.body = transformStatementList(node.body, null);
        return node;

      case 'BlockStatement':
        node.body = transformStatementList(node.body, retVarName);
        return node;

      case 'SwitchCase':
        if (node.test) node.test = transformNode(node.test, retVarName, null);
        node.consequent = transformStatementList(node.consequent, retVarName);
        return node;

      case 'ForStatement':
        // Skip instrumenting `init` and `update` (e.g. `i++`) to keep tight loops fast and clean
        if (node.test) node.test = transformNode(node.test, retVarName, null);
        if (node.body) node.body = transformNode(node.body, retVarName, null);
        return node;

      case 'FunctionDeclaration':
      case 'FunctionExpression':
      case 'ArrowFunctionExpression':
        wrapFunctionBody(node, inferredName, false);
        return node;

      case 'MethodDefinition': {
        const keyName =
          node.key?.type === 'Identifier'
            ? node.key.name
            : node.key?.type === 'Literal'
              ? String(node.key.value)
              : 'method';
        const fullName = inferredName ? `${inferredName}.${keyName}` : keyName;
        if (node.value && node.value.type === 'FunctionExpression') {
          wrapFunctionBody(node.value, fullName, node.kind === 'constructor');
        }
        return node;
      }

      case 'ClassDeclaration':
      case 'ClassExpression': {
        const clsName = node.id?.name || inferredName || 'Class';
        if (node.superClass) {
          node.superClass = transformNode(node.superClass, retVarName, null);
        }
        if (node.body?.body) {
          node.body.body = node.body.body.map((memberNode: AstNode) =>
            transformNode(memberNode, retVarName, clsName),
          );
        }
        return node;
      }

      case 'ReturnStatement': {
        if (node.argument) {
          const arg = transformNode(node.argument, retVarName, null);
          if (retVarName) {
            node.argument = {
              type: 'AssignmentExpression',
              operator: '=',
              left: ident(retVarName),
              right: arg,
            };
          } else {
            node.argument = arg;
          }
        }
        return node;
      }

      case 'VariableDeclarator': {
        const nameHint = node.id?.type === 'Identifier' ? node.id.name : null;
        if (node.init) {
          node.init = transformNode(node.init, retVarName, nameHint);
        }
        return node;
      }

      case 'Property': {
        const propHint =
          !node.computed && node.key?.type === 'Identifier' ? node.key.name : null;
        if (node.computed) {
          node.key = transformNode(node.key, retVarName, null);
        }
        node.value = transformNode(node.value, retVarName, propHint);
        return node;
      }

      case 'AssignmentExpression': {
        const line = lineOf(node);
        const lhs = node.left;
        const nameHint =
          lhs.type === 'Identifier'
            ? lhs.name
            : lhs.type === 'MemberExpression'
              ? formatMemberLabel(lhs)
              : null;

        node.right = transformNode(node.right, retVarName, nameHint);

        if (!traceWrites) {
          if (lhs.type === 'MemberExpression') {
            lhs.object = transformNode(lhs.object, retVarName, null);
            if (lhs.computed) lhs.property = transformNode(lhs.property, retVarName, null);
          }
          return node;
        }

        if (lhs.type === 'Identifier' && !lhs.name.startsWith('__le_')) {
          return traceCall('wr', [
            lit(lhs.name),
            lit(meta.fileName),
            lit(meta.fileId),
            lit(line),
            buildSafePrevExpr(lhs.name),
            node,
          ]);
        }

        if (lhs.type === 'MemberExpression' && SUPPORTED_MEMBER_ASSIGN_OPS.has(node.operator)) {
          const objExpr = transformNode(lhs.object, retVarName, null);
          const propExpr = lhs.computed
            ? transformNode(lhs.property, retVarName, null)
            : lit(lhs.property.name);
          const label = formatMemberLabel(lhs);
          return traceCall('pa', [
            objExpr,
            propExpr,
            lit(label),
            lit(meta.fileName),
            lit(meta.fileId),
            lit(line),
            lit(node.operator),
            node.right,
          ]);
        }

        return node;
      }

      case 'UpdateExpression': {
        if (!traceWrites) return node;
        const line = lineOf(node);
        const arg = node.argument;
        if (arg.type === 'Identifier' && !arg.name.startsWith('__le_')) {
          if (node.prefix) {
            return traceCall('wr', [
              lit(arg.name),
              lit(meta.fileName),
              lit(meta.fileId),
              lit(line),
              ident(arg.name),
              node,
            ]);
          }
          return traceCall('wp', [
            lit(arg.name),
            lit(meta.fileName),
            lit(meta.fileId),
            lit(line),
            ident(arg.name),
            node,
            ident(arg.name),
          ]);
        }

        if (arg.type === 'MemberExpression') {
          const objExpr = transformNode(arg.object, retVarName, null);
          const propExpr = arg.computed
            ? transformNode(arg.property, retVarName, null)
            : lit(arg.property.name);
          const label = formatMemberLabel(arg);
          return traceCall('pu', [
            objExpr,
            propExpr,
            lit(label),
            lit(meta.fileName),
            lit(meta.fileId),
            lit(line),
            lit(node.operator),
            lit(Boolean(node.prefix)),
          ]);
        }

        return node;
      }

      case 'ExportDefaultDeclaration': {
        node.declaration = transformNode(node.declaration, retVarName, 'default');
        return node;
      }

      case 'ExportNamedDeclaration': {
        if (node.declaration) {
          node.declaration = transformNode(node.declaration, retVarName, null);
        }
        return node;
      }

      case 'ImportDeclaration':
        return node;

      default: {
        for (const key of Object.keys(node)) {
          if (key === 'type' || key === 'loc' || key === 'start' || key === 'end') continue;
          const val = node[key];
          if (Array.isArray(val)) {
            for (let i = 0; i < val.length; i++) {
              if (val[i] && typeof val[i] === 'object' && typeof val[i].type === 'string') {
                val[i] = transformNode(val[i], retVarName, null);
              }
            }
          } else if (val && typeof val === 'object' && typeof val.type === 'string') {
            node[key] = transformNode(val, retVarName, null);
          }
        }
        return node;
      }
    }
  }

  try {
    transformNode(ast, null, null);
    const output = generate(ast as unknown as Parameters<typeof generate>[0]);
    return { code: output };
  } catch (err) {
    return {
      code,
      warning: `Trace auto-skipped for ${meta.fileName}: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

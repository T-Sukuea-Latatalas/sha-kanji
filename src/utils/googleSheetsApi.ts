import { KanjiEntry, SheetMetadata } from '../types/kanji';
import { entriesToSheetValues, sheetValuesToEntries } from './kanjiLogic';

const SHEETS_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';

export class SheetsApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function handleResponse(res: Response) {
  if (res.status === 401 || res.status === 403) {
    throw new SheetsApiError(
      'Google アカウントへの接続期限が切れたか、権限がありません。再接続してください。',
      res.status
    );
  }
  if (!res.ok) {
    let detail = '';
    try {
      const json = await res.json();
      detail = json?.error?.message ?? '';
    } catch {
      // ignore
    }
    throw new SheetsApiError(
      detail ? `表計算の読み込みに失敗しました（${detail}）。` : '表計算の操作に失敗しました。',
      res.status
    );
  }
  return res.json();
}

/**
 * スプレッドシートの題名とシート（タブ）一覧を取得する。
 * シート名を "Sheet1" と決め打ちせず必ず実際の名前を取得する。
 */
export async function fetchSpreadsheetMetadata(
  spreadsheetId: string,
  accessToken: string
): Promise<SheetMetadata> {
  const res = await fetch(
    `${SHEETS_BASE}/${encodeURIComponent(
      spreadsheetId
    )}?fields=spreadsheetId,properties.title,sheets.properties(sheetId,title)`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  const data = await handleResponse(res);
  return {
    spreadsheetId: data.spreadsheetId,
    title: data.properties?.title ?? '無題の表',
    sheets: (data.sheets ?? []).map((s: { properties: { sheetId: number; title: string } }) => ({
      sheetId: s.properties.sheetId,
      title: s.properties.title,
    })),
  };
}

/**
 * 指定タブから全行を読み込み、KanjiEntry[] と生データ配列を返す
 */
export async function readSheetEntries(
  spreadsheetId: string,
  sheetTitle: string,
  accessToken: string
): Promise<{ entries: KanjiEntry[]; rawRows: string[][] }> {
  const range = `'${sheetTitle.replace(/'/g, "''")}'!A1:L1000`;
  const res = await fetch(
    `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  const data = await handleResponse(res);
  const rawRows: string[][] = Array.isArray(data.values) ? data.values : [];
  return {
    entries: sheetValuesToEntries(rawRows, 'sheet'),
    rawRows,
  };
}

/**
 * 新規 Google スプレッドシートを作成し、初期見出しと任意の語彙データを書き込む
 */
export async function createVocabularySpreadsheet(
  title: string,
  initialEntries: KanjiEntry[],
  accessToken: string
): Promise<SheetMetadata> {
  const createRes = await fetch(SHEETS_BASE, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      properties: { title },
      sheets: [{ properties: { title: '語彙一覧' } }],
    }),
  });
  const created = await handleResponse(createRes);
  const meta: SheetMetadata = {
    spreadsheetId: created.spreadsheetId,
    title: created.properties?.title ?? title,
    sheets: (created.sheets ?? []).map(
      (s: { properties: { sheetId: number; title: string } }) => ({
        sheetId: s.properties.sheetId,
        title: s.properties.title,
      })
    ),
  };

  const tabName = meta.sheets[0]?.title ?? '語彙一覧';
  await overwriteSheetEntries(meta.spreadsheetId, tabName, initialEntries, accessToken);
  return meta;
}

/**
 * 指定タブの内容をすべて上書きする（呼び出し前に必ず利用者確認を行うこと）
 */
export async function overwriteSheetEntries(
  spreadsheetId: string,
  sheetTitle: string,
  entries: KanjiEntry[],
  accessToken: string
): Promise<void> {
  const safeTab = `'${sheetTitle.replace(/'/g, "''")}'`;
  // 既存行をクリアしてから書き込み
  const clearRes = await fetch(
    `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(
      `${safeTab}!A1:L1000`
    )}:clear`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  await handleResponse(clearRes);

  const values = entriesToSheetValues(entries);
  const updateRes = await fetch(
    `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(
      `${safeTab}!A1`
    )}?valueInputOption=USER_ENTERED`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ values }),
    }
  );
  await handleResponse(updateRes);
}

/**
 * 指定タブの末尾に語彙を1件追加する（呼び出し前に必ず利用者確認を行うこと）
 */
export async function appendSheetEntry(
  spreadsheetId: string,
  sheetTitle: string,
  entry: KanjiEntry,
  accessToken: string
): Promise<void> {
  const safeTab = `'${sheetTitle.replace(/'/g, "''")}'`;
  const row = entriesToSheetValues([entry])[1];
  const res = await fetch(
    `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(
      `${safeTab}!A1:L1`
    )}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ values: [row] }),
    }
  );
  await handleResponse(res);
}

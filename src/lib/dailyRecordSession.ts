import type { Article } from "./api";

export interface DailyRecordDraft {
  date: string;
  title: string;
  content: string;
  mood: string;
  tags: string[];
  /** 可选的主题/项目空间；缺省保持旧客户端的无空间记录语义。 */
  spaces?: string[];
}

export interface DailyRecordPort {
  create(draft: DailyRecordDraft & { expected_revision?: string }): Promise<Article>;
  update(id: string, draft: Omit<DailyRecordDraft, "date"> & { expected_revision?: string }): Promise<Article>;
}

export type SaveResult =
  | { applied: true; article: Article }
  | { applied: false; article: null };

export class DailyRecordSession {
  article: Article | null = null;
  private generation = 0;
  private editRevision = 0;
  private requestRevision = 0;
  private date = "";
  private readonly port: DailyRecordPort;
  private saveTail: Promise<void> = Promise.resolve();

  constructor(port: DailyRecordPort) {
    this.port = port;
  }

  begin(date: string, article: Article | null): number {
    this.generation += 1;
    this.editRevision = 0;
    this.requestRevision = 0;
    this.saveTail = Promise.resolve();
    this.date = date;
    this.article = article;
    return this.generation;
  }

  acceptLoaded(generation: number, article: Article | null): boolean {
    if (generation !== this.generation || this.editRevision !== 0 || this.requestRevision !== 0) return false;
    this.article = article;
    return true;
  }

  markEdited(): void {
    this.editRevision += 1;
  }

  clear(): void {
    this.generation += 1;
    this.editRevision = 0;
    this.requestRevision = 0;
    this.saveTail = Promise.resolve();
    this.article = null;
  }

  whenIdle(): Promise<void> {
    return this.saveTail;
  }

  async save(draft: DailyRecordDraft): Promise<SaveResult> {
    const generation = this.generation;
    const editRevision = this.editRevision;
    const requestRevision = ++this.requestRevision;
    const previousSave = this.saveTail;
    let releaseSave!: () => void;
    this.saveTail = new Promise<void>((resolve) => { releaseSave = resolve; });
    await previousSave;
    const isStale = () => generation !== this.generation
      || draft.date !== this.date
      || editRevision !== this.editRevision
      || requestRevision !== this.requestRevision;
    if (isStale()) {
      releaseSave();
      return { applied: false, article: null };
    }
    const existing = this.article;
    let article: Article;
    try {
      article = existing
        ? await this.port.update(existing.id, {
            expected_revision: existing.revision,
            title: draft.title,
            content: draft.content,
            mood: draft.mood,
            tags: draft.tags,
            spaces: draft.spaces || [],
          })
        : await this.port.create({...draft, expected_revision: 'absent'});
    } catch (error) {
      releaseSave();
      if (isStale()) return { applied: false, article: null };
      throw error;
    }
    releaseSave();
    const applied = !isStale();
    if (!applied) {
      // Keep the next queued save conditional on our own latest write.
      if (article.revision && generation === this.generation) this.article = article;
      return { applied: false, article: null };
    }
    this.article = article;
    return { applied: true, article };
  }
}

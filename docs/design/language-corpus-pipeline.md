# Language Corpus Pipeline

更新时间：2026-07-13

## 1. 目标

这条流水线负责积累可追溯的英语和日语分级底层数据，同时保持“抓取候选”和“正式课程内容”分离。

```text
公开来源 -> 原始档案缓存 -> 标准化/分级 -> 候选资产 -> 人工审核 -> seed 内容
```

原始档案放在 `.runtime/language-corpus-cache/`，不会提交。仓库保存生成结果、来源、许可和验证脚本。

## 2. 数据来源

### 英语

- CEFR-J Wordlist 1.6：A1/A2 等级、词性和语义类别。明确允许在正确署名下用于研究和商业。
- NGSL 1.2：词频排名和每百万词频率，CC BY-SA 4.0。

### 日语

- JMdict：词条、读音、词性和英文释义，CC BY-SA 4.0。
- Tatoeba 日英句对（经 ManyThings 分发）：实际用例和语料频率，CC BY 2.0 France，必须保留句子级署名。

JLPT 官方没有发布完整的 N5-N1 词汇表。因此当前 N5/N4 是项目内部等级带：依据 Tatoeba 出现频率、JMdict priority 和现有人工 seed 锚点计算，不能描述为官方 JLPT 清单。

完整来源、URL、许可、署名和下载文件 SHA-256 位于：

```text
data/language-learning/corpus/source-manifest-v1.json
```

## 3. 生成产物

```text
data/language-learning/corpus/
  source-manifest-v1.json
  graded-lexicon-v1.json
  expression-candidates-v1.json
  coverage-report-v1.json
```

当前规模：

```text
English A1: 1199 lexical items
English A2: 1444 lexical items
Japanese N5: 799 lexical candidates
Japanese N4: 1201 lexical candidates
English expressions: 250 candidates
Japanese expressions: 250 candidates
Aligned sentence pairs processed: 117022
```

英语等级来自 CEFR-J 或项目人工 seed。日语等级和所有表达都保留 `level_status`、`level_confidence`、`level_basis` 和 `review_status`。

表达中的 `…` 表示可替换或需要补全的前后文，例如：

```text
I'd like …
Could you …
…てもいいですか
…と思います
```

每个表达候选保存原始双语例句、Tatoeba sentence ID 和作者署名。

## 4. 环境与运行

首次安装：

```bash
python3 -m venv .venv-corpus
.venv-corpus/bin/python -m pip install -r scripts/requirements-language-corpus.txt
.venv-corpus/bin/scrapling install --force
```

联网抓取并重建：

```bash
npm --script-shell=/bin/zsh run build:language-corpus
```

使用缓存离线重建：

```bash
npm --script-shell=/bin/zsh run build:language-corpus -- --offline
```

强制刷新来源：

```bash
npm --script-shell=/bin/zsh run build:language-corpus -- --refresh
```

验证生成资产：

```bash
npm --script-shell=/bin/zsh run validate:language-corpus
```

验证检查来源许可、文件哈希、唯一 ID、等级披露、数据规模、Tatoeba 署名和现有 seed 覆盖。

## 5. 从候选进入正式课程

生成数据不能直接视为教学定稿。推荐 promotion 流程：

1. 按语言、等级、交际功能和场景筛选候选。
2. 检查自然度、词义、正式度和学习前置要求。
3. 为表达补充 slots、常见错误、替换例句和目标场景。
4. 将审核完成的条目写入 `seed-content-v1.json`。
5. 运行 `build:language-seed` 和 `validate:language-system`。

建议下一步先从旅行、餐饮、住宿、购物四个场景域选出每个等级 150-300 个核心词和 80-120 个表达，而不是一次性把完整候选库展示给学习者。

## 6. 许可边界

- 不抓取或重新发布 Oxford、English Vocabulary Profile 等没有明确批量再发布许可的商业词表。
- NGSL 和 JMdict 属于 ShareAlike 来源，生产分发前要确认组合数据的署名与相同方式共享义务。
- Tatoeba 候选必须保留记录中的句子 ID、贡献者和 attribution。
- `.runtime` 中的原始档案只是构建缓存，不进入发布包。

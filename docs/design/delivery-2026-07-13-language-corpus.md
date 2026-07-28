# Delivery: Graded Language Corpus Foundation

日期：2026-07-13

## 本轮完成

- 新增可重复运行的公开数据抓取和标准化脚本 `scripts/build-language-corpus.py`。
- 使用 Scrapling 验证来源页面，二进制原始资料缓存到 `.runtime`。
- 接入 CEFR-J 1.6、NGSL 1.2、JMdict 和 Tatoeba/ManyThings 日英句对。
- 生成英 A1/A2、日 N5/N4 分级词汇候选以及双语表达候选。
- 保存来源许可、署名、artifact SHA-256、等级依据和置信度。
- 新增独立验证脚本，并纳入 `validate:language-system`。

## 交付规模

```text
4643 lexical items
500 expression candidates
117022 aligned sentence pairs processed
21/21 existing seed vocabulary items covered
```

等级分布：

```text
A1 1199
A2 1444
N5 799
N4 1201
```

表达分布：

```text
A1 125
A2 125
N5 125
N4 125
```

## 验证

```bash
npm --script-shell=/bin/zsh run validate:language-corpus
```

最近结果：

```text
language corpus ok - 4643 lexical items ({"A1":1199,"A2":1444,"N4":1201,"N5":799}), 500 expression candidates ({"A1":125,"A2":125,"N4":125,"N5":125}), 117022 aligned sentences checked
```

## 边界

- 日语 N5/N4 是明确标注的内部估计，不是官方 JLPT 词表。
- 500 条表达是带语料证据的候选，需要教师或母语者审核后才能进入正式 seed。
- 外部数据的许可和署名不能从生成资产中移除。
- 抓取流水线不修改现有场景课程；它为后续内容 authoring 提供底层候选池。

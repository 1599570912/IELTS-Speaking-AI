# Contributing to IELTS Speaking AI

Thanks for your interest in improving this project.

## Ways to contribute

- Report bugs via [GitHub Issues](https://github.com/1599570912/IELTS-Speaking-AI/issues)
- Suggest features or learning-content improvements
- Improve documentation (README, usage guides)
- Submit code fixes or new practice features

## Development workflow

1. Fork the repository
2. Create a feature branch: `git checkout -b feature/your-change`
3. Make focused changes and keep commits clear
4. If you touch the language-learning stack, run relevant checks:

```bash
npm run validate:language-prototype
# or the fuller suite when applicable
npm run validate:language-system
```

5. Open a Pull Request describing **what** changed and **why**

## Project layout (quick map)

| Path | Purpose |
|------|---------|
| `ielts-speaking-app-ai.html` | Main browser IELTS speaking practice app |
| `speech-recognition-module.js` | Speech recognition helpers |
| `ielts-question-bank.js` | Question bank |
| `advanced-analysis-engine.js` | Scoring / analysis logic |
| `language-learning-*.{html,js,css}` | Language-learning prototype |
| `data/language-learning/` | Schema, seed content, corpus artifacts |
| `scripts/` | Validation, API, corpus, and provider scripts |
| `docs/design/` | Design notes and delivery logs |
| `src/`, `android/`, `ios/` | React Native mobile scaffolding |

## Code style

- Prefer small, reviewable PRs
- Do not commit secrets, API keys, `.env`, `.venv-corpus/`, or `.runtime/`
- Keep user voice data local; avoid uploading personal audio to third parties by default

## License

By contributing, you agree that your contributions are licensed under the MIT License.

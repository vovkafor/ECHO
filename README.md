<img src="local/cube.png" alt="ECHO" width="84" />

# ECHO

Локальный ассистент для собеседований и рабочих встреч на Mac с Apple Silicon. Отвечает в оверлее, разбирает CV и вакансии, распознаёт речь и текст с экрана, анализирует фотографии через локальную Ollama. Облачный резерв отключён по умолчанию.

## Запуск

Потребуются инструменты Xcode, Node.js, Rust и Ollama для arm64. Запустите Ollama. В корне проекта выполните команды

```sh
ollama pull qwen3:8b
ollama pull qwen3:4b
ollama pull qwen3-vl:4b
npm run local:install
npm run local:test
npm run app:build
open local/artifacts/ECHO-darwin-arm64/ECHO.app
```

В **CV & Job Match** добавьте резюме. Выберите **Meeting modes → Looking for work** или **Team Meet** и нажмите **Start ECHO**. Камера прикрепляет изображение экрана к вопросу. Запись звука запускается отдельной кнопкой.

[Инструкция и тесты](LOCAL-MAC.md) · [Лицензия](LICENSE) · [Авторы и изменения](NOTICE.md)

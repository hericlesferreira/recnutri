# RecNutri

Gravador instalável para Windows que combina tela, webcam e microfone em um vídeo. A gravação acontece no computador. A publicação opcional usa Cloudflare Workers e Durable Objects com SQLite.

## O que já funciona

- gravação da tela inteira, de uma janela ou de uma aba;
- webcam sobreposta no canto do vídeo;
- microfone e, quando o Windows/navegador permitir, áudio da tela;
- pausar, continuar, visualizar e baixar em WebM;
- instalação como aplicativo pelo Microsoft Edge ou Google Chrome;
- envio em partes de vídeos de até 300 MiB, com margem para gravar 10 minutos na qualidade padrão;
- página exclusiva para o paciente, streaming com suporte a seek e exclusão remota;
- senha de publicação, URLs imprevisíveis e bloqueio de indexação.

## Rodar no computador

Requer Node.js 22 ou mais recente.

```bash
npm install
npm run dev
```

Abra o endereço exibido no terminal. O navegador pedirá acesso à câmera, microfone e tela somente quando necessário.

## Compartilhar com um paciente

Abra o [RecNutri](https://recnutri.nutri-hericles.workers.dev/), clique na engrenagem e informe a chave de publicação. Após gravar, clique em **Publicar e criar link** e copie o endereço. O paciente abre o vídeo no navegador. A chave de publicação fica na sessão do navegador e só deve ser usada por quem publica.

Para publicar em outra conta, configure `PUBLISH_KEY_HASH` com o SHA-256 em hexadecimal de uma chave aleatória forte e instale o Worker pelo Cloudflare CLI. Mantenha a conta no Workers Free para que o serviço interrompa operações ao atingir a franquia. O build somente local continua disponível com `npx vite build --mode local-only`.

## Instalar no Windows

Abra o endereço publicado no Microsoft Edge. No menu do navegador, escolha **Aplicativos → Instalar RecNutri**. Ele passará a aparecer no menu Iniciar e abrirá em uma janela própria.

## Privacidade e limites

Qualquer pessoa com o link pode assistir. Os links expiram sete dias após a publicação. Para revogar antes disso, use **Excluir da internet** na tela da gravação concluída. A gravação fica em memória até ser publicada ou baixada. Se o vídeo exceder 300 MiB, grave em blocos mais curtos.

## Comandos

```bash
npm run typecheck
npm run lint
npm run build
npm run deploy
```

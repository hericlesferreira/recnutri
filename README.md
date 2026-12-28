# RecNutri

Gravador leve e instalável para Windows que combina tela, webcam e microfone em um único vídeo. O processamento acontece no próprio computador. O vídeo pode ser baixado localmente ou publicado em um link exclusivo usando Cloudflare Workers + R2.

## O que já funciona

- gravação da tela inteira, de uma janela ou de uma aba;
- webcam sobreposta no canto do vídeo;
- microfone e, quando o Windows/navegador permitir, áudio da tela;
- pausar, continuar, visualizar e baixar em WebM;
- instalação como aplicativo pelo Microsoft Edge ou Google Chrome;
- upload multipart de vídeos grandes;
- página exclusiva para o paciente, streaming com suporte a seek e exclusão remota;
- senha de publicação, URLs imprevisíveis e bloqueio de indexação.

## Rodar no computador

Requer Node.js 22 ou mais recente.

```bash
npm install
npm run dev
```

Abra o endereço exibido no terminal. O navegador pedirá acesso à câmera, microfone e tela somente quando necessário.

## Publicar gratuitamente na Cloudflare

A versão pública em [recnutri.nutri-hericles.workers.dev](https://recnutri.nutri-hericles.workers.dev/) usa somente arquivos estáticos e salva os vídeos no computador. Para reproduzir esse build, execute `npx vite build --mode local-only`. Os arquivos para publicação ficam em `dist/`.

Para ativar links de vídeo, o R2 exige assinatura com cobrança por excedente. A franquia padrão inclui 10 GB-mês de armazenamento. Confira os preços do R2 antes de ativar essa opção.

1. Instale as dependências com `npm install`.
2. Entre na Cloudflare com `npx cf auth login`.
3. Crie o bucket: `npx cf r2 buckets create --name recnutri-videos`.
4. Cadastre uma senha forte como secret `UPLOAD_PASSWORD` usando o comando de secrets indicado por `npx cf cli search "create worker secret"`.
5. Execute `npm run deploy`.

Depois do deploy, abra o RecNutri, clique na engrenagem e informe a mesma senha. A senha fica apenas na sessão do navegador e não é gravada no repositório.

## Instalar no Windows

Abra o endereço publicado no Microsoft Edge. No menu do navegador, escolha **Aplicativos → Instalar RecNutri**. Ele passará a aparecer no menu Iniciar e abrirá em uma janela própria.

## Privacidade e limites

O link funciona como uma chave: qualquer pessoa que o receber pode assistir. Compartilhe somente com o paciente correto e exclua o vídeo após o período necessário. Esta primeira versão mantém a gravação em memória até ela ser salva; para aulas muito longas, prefira blocos menores. Dez gigabytes comportam aproximadamente 7 horas de gravação na qualidade padrão do aplicativo, variando conforme o conteúdo.

## Comandos

```bash
npm run typecheck
npm run lint
npm run build
npm run deploy
```

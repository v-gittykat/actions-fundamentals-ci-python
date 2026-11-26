## Fase 1 — desenho, rodada 3

> [!NOTE]
> This file preserves the original approved outline. The owner later authorized public previews without a license for testing and review; the final license and its holder remain pending.

Vamos seguir com **dois exercícios independentes**, um por linguagem, mantendo o mesmo cenário e os mesmos objetivos.

| Versão | Título | Repositório público proposto |
|---|---|---|
| Python | *GitHub Actions Fundamentals: Build Your Python CI* | `v-gittykat/actions-fundamentals-ci-python` |
| JavaScript | *GitHub Actions Fundamentals: Build Your JavaScript CI* | `v-gittykat/actions-fundamentals-ci-javascript` |

Os alunos criarão suas próprias cópias com o prefixo `skills-`. Como alternativas de nome, poderíamos usar `actions-fundamentals-python-ci` / `actions-fundamentals-javascript-ci`, ou `actions-python-ci-challenge` / `actions-javascript-ci-challenge`.

**Público e resultado:** participantes que concluíram Fundamentals criarão e protegerão um CI e diagnosticarão uma falha. A meta continua sendo **aproximadamente 20 minutos por versão**, a validar na prática. Não incluiremos temas do Intermediate.

### Jornada — igual nas duas versões

#### 1. Build your CI

**Theory:** A workflow defines the events and jobs that automate a repository task. A CI job can check out the code, set up a language runtime, and run tests on a GitHub-hosted runner.

**Activity — GitHub UI**
1. Criar `.github/workflows/ci.yml` com `push`, `pull_request`, Ubuntu e `contents: read`.
2. Configurar checkout e, conforme a versão:
   - **Python:** `setup-python`, Python 3.12 e `python -m unittest discover -s tests -v`.
   - **JavaScript:** `setup-node`, Node.js 26 e `node --test`, usando o [test runner integrado](https://nodejs.org/api/test.html).
3. Fazer o commit, conferir o run e comentar `check step 1` na issue do exercício.

**Ajuda:** conferir o caminho do arquivo, a indentação e se Actions está habilitado.

**Validação:** o comentário aciona a checagem da configuração e do run de `push` do commit atual, incluindo a execução dos testes. `pull_request` será verificado na configuração, sem exigir abrir um PR nesta atividade. **Resultado:** CI funcionando.

#### 2. Diagnose and fix

**Theory:** A failing test shows that the actual result differs from the expected result. The failed step’s log helps locate the problem; a new commit starts a run that includes the fix.

**Activity 1 — GitHub UI**
1. Adicionar o teste fornecido para verificar que um carrinho vazio tem frete zero: `tests/test_shipping.py` em Python ou `tests/shipping.test.js` em JavaScript.
2. Fazer o commit e encontrar o run que falhou.

**Ajuda:** conferir o nome e a pasta do teste e aguardar o run terminar.

**Activity 2 — GitHub UI**
1. Usar o log para corrigir o cálculo em `shop.py` ou `shop.js`, mantendo o teste.
2. Fazer um novo commit, conferir o novo run verde e comentar `check step 2`.

**Ajuda:** reexecutar o run antigo não testa o novo commit; procure o run da correção.

**Validação:** exige uma falha após a inclusão do teste e um sucesso em commit posterior, com o teste preservado. **Resultado:** teste adicional e correção.

#### 3. Secure your workflow

**Theory:** A workflow should receive only the permissions it needs. Pinning actions to full commit SHAs makes their referenced code immutable.

**Activity — GitHub UI**
1. Revisar `contents: read`, fixar checkout e a action de setup pelos SHAs fornecidos e desativar a persistência de credenciais no checkout.
2. Fazer o commit, conferir o run verde e comentar `check step 3`.

**Ajuda:** conferir a indentação de `permissions` e `with` e usar os SHAs indicados nas instruções.

**Validação:** verifica permissões, referências, checkout e run do commit. **Resultado:** workflow revisado.

### Arquivos e próximos cuidados

Cada repositório terá `README.md`, licença, app e testes iniciais; instruções em `.github/steps/1-step.md` a `3-step.md` e `x-review.md`; workflows de acompanhamento `0-start-exercise.yml` a `3-step.yml`; e um verificador de apoio. O aluno criará o workflow de CI e o novo teste. O desenho aprovado será registrado em `.github/exercise-outline.md`.

A licença final e seu titular serão confirmados antes da publicação. **Os dois repositórios serão públicos após construção, revisão e confirmação final; nenhum foi criado ainda.**

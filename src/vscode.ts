import * as vscode from "vscode";
import {
    Helmsman,
    HelmsmanConfig,
    HelmsmanHandle,
    HelmsmanProvider,
    HelmsmanSuggestedInputContext,
    HelmsmanSuggestedOutputContext,

    HelmsmanOllamaProvider,
    HelmsmanOllamaProviderConfig,
    HelmsmanProviderMixin
} from "./helmsman.ts";

export function activate(context: vscode.ExtensionContext) {
    const config = vscode.workspace.getConfiguration("helmsman");
    const ollama_config = config.get<
        Partial<HelmsmanOllamaProviderConfig>
    >("ollama");

    const ollama = HelmsmanOllamaProvider(ollama_config);
    const provider = new HelmsmanVscodeCompletionItemProvider(ollama, {
        debounce: config.get<number>("debounce")
    });
    const subscriber = vscode.languages.registerInlineCompletionItemProvider(
        { pattern: "**" },
        provider
    );
    context.subscriptions.push(subscriber);
}

export function deactivate() {}

type HelmsmanVscodeProviderInputContext = HelmsmanSuggestedInputContext & {
    readonly cancellation_token: vscode.CancellationToken
}

class HelmsmanVscodeProviderMixin<
    Provider extends HelmsmanProvider
> extends HelmsmanProviderMixin<
    HelmsmanVscodeProviderInputContext,
    unknown,
    Provider
> {
    public override tryFill(
        input: HelmsmanVscodeProviderInputContext,
        handle: HelmsmanHandle
    ): Promise<HelmsmanSuggestedOutputContext> {
        if (input.cancellation_token.isCancellationRequested) {
            // Safety: the main fill function will check if the value
            // is truthy, which undefined is not, and handle it accordingly
            return new Promise((resolve) => resolve(
                undefined as unknown as HelmsmanSuggestedOutputContext
            ));
        }
        return this.provider.tryFill(input, handle);
    }
}

class HelmsmanVscodeCompletionItemProvider<Provider extends HelmsmanProvider>
implements
    vscode.InlineCompletionItemProvider
{
    private __helmsman: Helmsman<
        HelmsmanVscodeProviderMixin<Provider>,
        HelmsmanVscodeProviderInputContext
    >;
    public constructor(
        provider: Provider,
        config?: Partial<HelmsmanConfig>
    ) {
        const mixin = new HelmsmanVscodeProviderMixin(provider);
        this.__helmsman = Helmsman(mixin, config);
    }

    public provideInlineCompletionItems(
        document: vscode.TextDocument,
        position: vscode.Position,
        _vscode_inline_completion_context: vscode.InlineCompletionContext,
        cancellation_token: vscode.CancellationToken
    ): vscode.ProviderResult<
        vscode.InlineCompletionItem[] | vscode.InlineCompletionList
    > {
        const offset = document.offsetAt(position);
        const prefix = document.getText().substring(0, offset);
        const suffix = document.getText().substring(offset);

        const context: HelmsmanVscodeProviderInputContext = {
            prefix, suffix, cancellation_token,
        };

        function transformPrediction(
            prediction: HelmsmanSuggestedOutputContext | undefined
        ) {
            if (!prediction) return [];
            const completion = new vscode.InlineCompletionItem(
                prediction,
                new vscode.Range(position, position)
            );
            return [completion];
        }

        return this.__helmsman.fill(context).then(transformPrediction);
    }
}

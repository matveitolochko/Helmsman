/// <reference lib="dom" />

export type HelmsmanConfig = {
    /** Debounce duration in milliseconds */
    debounce: number;
}
//deno-lint-ignore no-namespace
export namespace HelmsmanConfig {
    export const DEFAULT: HelmsmanConfig = {
        debounce: 400,
    };
}

export type HelmsmanOllamaProviderConfig = {
    /** Ollama's API URL (all the way up to, and including `/api/`) */
    url: URL,
    /** Model name */
    model: string;
    /** System prompt for the model to generate a response from */
    system?: string;
    /**
     * When true, returns separate thinking output in addition to content.
     * Can be a boolean (true/false) or a string ("high", "medium", "low")
     * for supported models.
    */
    think?: boolean | "high" | "medium" | "low";
    /**
     * Model keep-alive duration
     * (for example `5m` or `0` to unload immediately) 
    */
    keep_alive?: string;
    /** Random seed used for reproducible outputs (int) */
    seed?: number;
    /** Controls randomness in generation (higher = more random) */
    temperature?: number;
    /** Limits next token selection to the K most likely (int) */
    top_k?: number;
    /** Cumulative probability threshold for nucleus sampling */
    top_p?: number;
    /** Minimum probability threshold for token selection */
    min_p?: number;
    /** Stop sequences that will halt generation */
    stop?: string | string[]
    /** Context length size (number of tokens) */
    num_ctx?: number;
    /** Maximum number of tokens to generate */
    num_predict?: number;
}
//deno-lint-ignore no-namespace
export namespace HelmsmanOllamaProviderConfig {
    export const DEFAULT: HelmsmanOllamaProviderConfig = {
        model: "qwen2.5-coder:1.5b-base",
        stop: ["<EOT>", "\n\n"],
        num_predict: 64,
        temperature: 0.7,
        top_k: 40,
        top_p: 0.7,
        keep_alive: "3m",
        think: false,
        url: new URL("http://localhost:11434/api/")
    };
}

export type HelmsmanSuggestedInputContext = {
    readonly prefix: string;
    readonly suffix: string;
};
export type HelmsmanSuggestedOutputContext = string;

export interface HelmsmanProvider<
    InputContext = HelmsmanSuggestedInputContext,
    OutputContext = HelmsmanSuggestedOutputContext,
> {
    tryFill(
        input: InputContext,
        handle: HelmsmanHandle
    ): Promise<OutputContext>;
}

export abstract class HelmsmanProviderMixin<
    MixinInputContext,
    MixinOutputContext,
    Provider extends HelmsmanProvider<
        InputContext,
        OutputContext
    >,
    InputContext = HelmsmanSuggestedInputContext,
    OutputContext = HelmsmanSuggestedOutputContext,
> implements HelmsmanProvider<
    MixinInputContext & InputContext,
    MixinOutputContext & OutputContext
> {
    public readonly provider: Provider;
    public constructor(provider: Provider) {
        this.provider = provider;
    }
    public abstract tryFill(
        input: MixinInputContext & InputContext,
        handle: HelmsmanHandle
    ): Promise<MixinOutputContext & OutputContext>;
}

export interface HelmsmanHandle {
    readonly config: HelmsmanConfig;
    readonly abortController: AbortController;
}

export interface Helmsman<
    Provider extends HelmsmanProvider<
        InputContext,
        OutputContext
    >,
    InputContext = HelmsmanSuggestedInputContext,
    OutputContext = HelmsmanSuggestedOutputContext,
> extends HelmsmanHandle {
    readonly provider: Provider;
    fill(context: InputContext): Promise<OutputContext | undefined>;
}
export function Helmsman<
    Provider extends HelmsmanProvider<
        InputContext,
        OutputContext
    >,
    InputContext,
    OutputContext,
>(
    provider: Provider,
    config?: Partial<HelmsmanConfig>,
): Helmsman<Provider, InputContext, OutputContext> {
    return new HelmsmanImpl<
        Provider, InputContext, OutputContext
    >(provider, config);
}

export interface HelmsmanOllamaProvider extends HelmsmanProvider {
    readonly config: HelmsmanOllamaProviderConfig;
}
export function HelmsmanOllamaProvider(
    config?: Partial<HelmsmanOllamaProviderConfig>
): HelmsmanOllamaProvider {
    return new HelmsmanOllamaProviderImpl(config);
}

class HelmsmanImpl<
    Provider extends HelmsmanProvider<
        InputContext,
        OutputContext
    >,
    InputContext,
    OutputContext,
>
    implements Helmsman<Provider, InputContext, OutputContext>
{
    private __provider: Provider;
    private __config: HelmsmanConfig;
    private __abort_controller: AbortController;
    private __debounce_timer_id: number | undefined = undefined;

    public constructor(
        provider: Provider,
        config?: Partial<HelmsmanConfig>
    ) {
        this.__provider = provider;
        this.__config = { ...HelmsmanConfig.DEFAULT, ...config };
        this.__abort_controller = new AbortController();
    }

    public get config(): HelmsmanConfig {
        return this.__config;
    }

    public get provider(): Provider {
        return this.__provider;
    }

    public get abortController(): AbortController {
        return this.__abort_controller;
    }

    public fill(
        context: InputContext
    ): Promise<OutputContext | undefined> {
        if (this.__debounce_timer_id) {
            clearTimeout(this.__debounce_timer_id);
        }
        if (this.__abort_controller) {
            this.__abort_controller.abort();
        }

        this.__abort_controller = new AbortController();
        

        return new Promise((resolve) => {
            const fillFunction = async () => {
                try {
                    const response = await this.provider.tryFill(
                        context, this
                    );
                    if (!response) {
                        // Safety: the provider yielded a value that is
                        // falsy, in any case this value is of no use.
                        return resolve(undefined);
                    }
                    return resolve(response);
                } catch (e) {
                    console.debug("Helmsman Provider raised an error:", e);
                    resolve(undefined);
                }
            };

            this.__debounce_timer_id = setTimeout(
                fillFunction,
                this.config.debounce
            );
        });
    }
}

class HelmsmanOllamaProviderImpl implements HelmsmanOllamaProvider {
    readonly config: HelmsmanOllamaProviderConfig;
    constructor(config?: Partial<HelmsmanOllamaProviderConfig>) {
        this.config = {
            ...HelmsmanOllamaProviderConfig.DEFAULT,
            ...config
        };
    }
    private __buildRequest(prefix: string, suffix: string): string {
        const body = {
            model: this.config.model,
            prompt: prefix,
            suffix: suffix,
            stream: false,
            options: {},
        };

        const def = (
            field: keyof HelmsmanOllamaProviderConfig,
            obj: object,
        ) => {
            if (this.config[field]) Object.defineProperty(obj, field, {
                value: this.config[field]
            });
        };

        def("system", body);
        def("think", body);
        def("keep_alive", body);
        def("seed", body.options);
        def("temperature", body.options);
        def("top_k", body.options);
        def("top_p", body.options);
        def("min_p", body.options);
        def("stop", body.options);
        def("num_ctx", body.options);
        def("num_predict", body.options);

        return JSON.stringify(body);
    }
    async tryFill(
        input: HelmsmanSuggestedInputContext,
        handle: HelmsmanHandle,
    ): Promise<HelmsmanSuggestedOutputContext> {
        const body = this.__buildRequest(input.prefix, input.suffix);
        const url = new URL("generate", this.config.url);
        const signal = handle.abortController.signal;

        const response = await helmsmanSafeFetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal,
            body,
        });

        if (!response) {
            // In the case that the response is undefined means that the
            // request was interrupted by the abort controller. This is ok, as
            // that means that soon a new request will be sent, and we are safe
            // to return undefined, as the upper fill function will handle it. 
            return undefined as unknown as HelmsmanSuggestedOutputContext;
        }
        
        if (!response.ok) throw new Error(
            "Ollama failed to respond. Is the server on?"
        );

        type ResponseJson = {
            readonly response: HelmsmanSuggestedOutputContext;
        }

        const json: ResponseJson = await response.json();
        return json.response;
    }
}

async function helmsmanSafeFetch(
    input: RequestInfo | URL,
    init?: RequestInit
): Promise<Response | undefined> {
    let response;
    try {
        response = await fetch(input, init);
    } catch (e: Error | unknown) {
        // If this is an error, but not an abort error, throw it.
        if (
            (e as Error)["name"] &&
            (e as Error)["name"] !== "AbortError"
        ) throw e;
        // Otherwise, return undefined, as the calling function will have to
        // handle the undefined case
        return undefined as unknown as Response;
    }
    return response;
}

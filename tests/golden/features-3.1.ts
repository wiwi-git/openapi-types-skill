// 이 파일은 openapi-types 스킬의 gen.mjs가 생성했습니다. 직접 수정하지 마세요.
// generator: gen.mjs 2.1.0
// source-sha256: e44c82029caa9a4cef12bf81f9fced088140c061c7ebff63ea33ad329f58c496
// openapi: 3.1.0

export interface paths {
    "/trees/{id}": {
        /**
         * Get a tree *\/ console.log('injected')
         * Line one
         * Line two with *\/ inside
         * Line three
         */
        get: {
            parameters: {
                query: {
                    "filter[name]"?: string | null;
                    sort: "asc" | "desc";
                };
                path: {
                    id: number;
                };
                cookie?: {
                    session?: {
                        uid?: string;
                    };
                };
            };
            responses: {
                /** OK */
                "2XX": {
                    content: {
                        "application/json": components["schemas"]["TreeNode"];
                    };
                };
                /** Anything */
                default: {
                    content?: never;
                };
            };
        };
    };
}

export interface components {
    schemas: {
        /** Recursive tree *\/ /* evil */
        TreeNode: {
            value: number | null;
            children?: components["schemas"]["TreeNode"][];
            parent?: components["schemas"]["TreeNode"] | null;
        };
        WeirdKeys: {
            "kebab-case": string;
            "has space": string;
            "1leading": string;
            "quote\"name": string;
            "back\\slash": string;
            /** *\/ export const pwned = 1; /* */
            "line\nbreak"?: string;
            __proto__: string;
            constructor: string;
            default: string;
            $ok: string;
            "한글": string;
            "200"?: string;
            "10"?: string;
        };
        Literals: {
            kind?: "literal";
            quoteEnum?: "a\"b" | "c'd" | "e\\f" | "*/";
            mixed?: "x" | 1 | true | null;
            negative?: -1 | 0.5 | 1000;
            nullableEnum?: "on" | "off" | null;
        };
        Shape: {
            r: number;
        } | {
            w: number;
            h: number;
        };
        ShapeList: (string | number)[];
        TaggedShape: components["schemas"]["Shape"] & {
            tag?: string;
        };
        MultiType: string | number | boolean | null;
        Anything: unknown;
        Nothing: never;
        AliasA: unknown;
        AliasB: unknown;
        PointsToAlias: components["schemas"]["AliasA"];
        SelfAllOf: unknown;
        SelfArray: unknown;
        Linked: {
            value: string;
            next?: components["schemas"]["Linked"];
            [key: string]: components["schemas"]["Linked"] | string | undefined;
        };
        Free: {
            [key: string]: unknown;
        };
        Animal: {
            animalType: string;
            name?: string;
        };
        Bird: components["schemas"]["Animal"] & {
            wings?: number;
        } & {
            animalType: "bird" | "avian";
        };
        Fish: components["schemas"]["Animal"] & {
            fins?: number;
        } & {
            animalType: "Fish";
        };
        Pond: {
            resident?: components["schemas"]["Fish"] & {
                animalType: "Fish";
            } | components["schemas"]["Bird"] & {
                animalType: "bird" | "avian";
            };
        };
    };
    responses: never;
    parameters: never;
    requestBodies: never;
    headers: never;
}

/** 응답 본문용 스키마: writeOnly 속성을 뺀 모양. readOnly/writeOnly 때문에 모양이 달라지는 스키마만 있습니다. */
export type readSchemas = Record<string, never>;

/** 요청 본문용 스키마: readOnly 속성을 뺀 모양. readOnly/writeOnly 때문에 모양이 달라지는 스키마만 있습니다. */
export type writeSchemas = Record<string, never>;

export type operations = Record<string, never>;

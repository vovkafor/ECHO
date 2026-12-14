// Small Node-API bridge. Swift owns ScreenCaptureKit and the event queue.
// All calls originate on Electron's main thread. No JS runs on AV callbacks.
#include <node_api.h>
#include <stdlib.h>

extern char *echo_recording(const char *command);

static napi_value dispatch(napi_env env, napi_callback_info info) {
    size_t count = 1, length = 0;
    napi_value arg, value;
    if (napi_get_cb_info(env, info, &count, &arg, NULL, NULL) != napi_ok ||
        count != 1 || napi_get_value_string_utf8(env, arg, NULL, 0, &length) != napi_ok ||
        length > 16384) {
        napi_throw_type_error(env, NULL, "Expected a recording command");
        return NULL;
    }
    char input[16385];
    if (napi_get_value_string_utf8(env, arg, input, sizeof(input), &length) != napi_ok) {
        napi_throw_error(env, NULL, "Invalid command");
        return NULL;
    }
    char *result = echo_recording(input);
    if (!result) return NULL;
    napi_status status = napi_create_string_utf8(env, result, NAPI_AUTO_LENGTH, &value);
    free(result);
    if (status != napi_ok) return NULL;
    return value;
}
NAPI_MODULE_INIT() {
    napi_value fn;
    napi_create_function(env, "dispatch", NAPI_AUTO_LENGTH, dispatch, NULL, &fn);
    return fn;
}

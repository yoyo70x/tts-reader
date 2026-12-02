"""Import-time shims that cut RSS without changing behaviour.

Each shim:
  * replaces a module (or submodule) that this app never exercises at
    runtime, and
  * materialises any attribute it is asked for as a throwaway class, so a
    miss costs a no-op instead of an AttributeError.

Everything here is a *lazy* placeholder: real names are only produced if
some code path actually asks for them, and only at the moment of asking.
"""

import dataclasses
import importlib
import sys
import types


def _delegate(real_name: str, stub: types.ModuleType) -> None:
    """Route unknown attributes of `stub` to the real module `real_name`."""

    def __getattr__(name: str):
        if name.startswith("__") and name.endswith("__"):
            raise AttributeError(name)
        sys.modules.pop(real_name, None)
        try:
            real = importlib.import_module(real_name)
        finally:
            sys.modules[real_name] = stub
        value = getattr(real, name)
        setattr(stub, name, value)
        return value

    stub.__getattr__ = __getattr__


def _placeholder(name: str, base: type = object) -> types.ModuleType:
    """A module whose every attribute is a throwaway subclass of `base`."""

    def __getattr__(attr: str):
        if attr.startswith("__") and attr.endswith("__"):
            raise AttributeError(attr)
        cls = type(
            attr,
            (base,),
            {
                "__init__": lambda self, *a, **d: None,
                # annotations like `Signal[T, U]` must keep working
                "__class_getitem__": classmethod(lambda cls, item: cls),
                "__module__": name,
            },
        )
        setattr(mod, attr, cls)
        return cls

    mod = types.ModuleType(name)
    mod.__path__ = []  # type: ignore[attr-defined]
    mod.__getattr__ = __getattr__  # type: ignore[attr-defined]
    return mod


def _install(name: str, base: type = object) -> None:
    if name in sys.modules:
        return
    mod = _placeholder(name, base)
    sys.modules[name] = mod
    parent, _, child = name.rpartition(".")
    if parent:
        pkg = sys.modules.get(parent)
        if pkg is not None:
            setattr(pkg, child, mod)


# --- attrs ---------------------------------------------------------------
# aiohttp only uses attr.s / attr.ib / attr.evolve, and only for frozen
# value objects. dataclasses models that, for zero import cost.

_MISSING = object()


def _attr_ib(type: object = _MISSING, default: object = _MISSING, **kw: object) -> object:
    if default is _MISSING and "factory" not in kw:
        field = dataclasses.field()
    elif "factory" in kw:
        field = dataclasses.field(default_factory=kw["factory"])  # type: ignore[arg-type]
    else:
        field = dataclasses.field(default=default)  # type: ignore[arg-type]
    if type is not _MISSING:
        field.type = type  # type: ignore[attr-defined]
    return field


def _attr_s(
    cls: type | None = None,
    /,
    *,
    auto_attribs: bool = False,
    frozen: bool = False,
    slots: bool = False,
    repr: bool = True,
    eq: bool = True,
    order: bool = False,
    init: bool = True,
    **_ignored: object,
):
    def wrap(klass: type) -> type:
        anns = dict(klass.__dict__.get("__annotations__", {}))
        for name, value in list(klass.__dict__.items()):
            if isinstance(value, dataclasses.Field) and name not in anns:
                anns[name] = getattr(value, "type", None) or object
        if anns:
            klass.__annotations__ = anns
        return dataclasses.dataclass(
            klass,
            init=init,
            repr=repr,
            eq=eq,
            order=order,
            frozen=frozen,
            slots=slots,
        )

    return wrap if cls is None else wrap(cls)


def _attr_evolve(inst: object, **changes: object) -> object:
    return dataclasses.replace(inst, **changes)  # type: ignore[arg-type]


def install_attr_shim() -> None:
    if "attr" in sys.modules:
        return
    stub = types.ModuleType("attr")
    stub.s = _attr_s  # type: ignore[attr-defined]
    stub.ib = _attr_ib  # type: ignore[attr-defined]
    stub.evolve = _attr_evolve  # type: ignore[attr-defined]
    stub.NOTHING = _MISSING  # type: ignore[attr-defined]
    stub.Factory = lambda factory: _attr_ib(factory=factory)  # type: ignore[attr-defined]
    _delegate("attr", stub)
    sys.modules["attr"] = stub


# --- urllib.request ------------------------------------------------------
# aiohttp.helpers imports exactly two names from it: getproxies and
# proxy_bypass. This app never uses a proxy.

def install_urllib_shim() -> None:
    if "urllib.request" in sys.modules:
        return
    stub = types.ModuleType("urllib.request")
    stub.getproxies = lambda: {}  # type: ignore[attr-defined]
    stub.proxy_bypass = lambda host: False  # type: ignore[attr-defined]
    stub.getproxies_environment = lambda: {}  # type: ignore[attr-defined]
    stub.proxy_bypass_environment = lambda host, proxies=None: False  # type: ignore[attr-defined]
    _delegate("urllib.request", stub)
    sys.modules["urllib.request"] = stub
    urllib_pkg = sys.modules.get("urllib")
    if urllib_pkg is not None:
        urllib_pkg.request = stub  # type: ignore[attr-defined]


# --- fastapi.openapi ----------------------------------------------------
# The whole package is imported eagerly (applications.py pulls docs/utils,
# _compat pulls constants, params.py pulls models) but is only ever executed
# when building /openapi.json -- which this app disables.

_OPENAPI_SUBS = (
    "fastapi.openapi",
    "fastapi.openapi.constants",
    "fastapi.openapi.docs",
    "fastapi.openapi.models",
    "fastapi.openapi.utils",
)

_OPENAPI_LITERALS = {
    "fastapi.openapi.constants": {"REF_TEMPLATE": "#/components/schemas/{model}"},
}


def install_openapi_shim() -> None:
    for name in _OPENAPI_SUBS:
        if name in sys.modules:
            continue
        mod = _placeholder(name)
        for attr, value in _OPENAPI_LITERALS.get(name, {}).items():
            setattr(mod, attr, value)
        sys.modules[name] = mod
        parent, _, child = name.rpartition(".")
        pkg = sys.modules.get(parent)
        if pkg is not None:
            setattr(pkg, child, mod)


# --- fastapi.security ----------------------------------------------------
# Imported by fastapi.dependencies so that Security()/SecurityBase() can be
# typed, then instantiated only for security-scheme parameters. This app has
# none.

_SECURITY_SUBS = (
    "fastapi.security",
    "fastapi.security.base",
    "fastapi.security.http",
    "fastapi.security.api_key",
    "fastapi.security.oauth2",
    "fastapi.security.open_id_connect_url",
    "fastapi.security.utils",
)


def install_security_shim() -> None:
    for name in _SECURITY_SUBS:
        _install(name)


# --- pydantic.v1 ---------------------------------------------------------
# fastapi._compat.shared does `from pydantic import v1` for *every* annotation
# it inspects at route-registration time, which pulls in all 24 v1 modules
# (~1.6 MB) purely so `lenient_issubclass(cls, v1.BaseModel)` can return False.
# A placeholder BaseModel makes that check return the same answer.

def install_pydantic_v1_shim() -> None:
    _install("pydantic.v1")


# --- pydantic.json_schema ------------------------------------------------
# FastAPI imports GenerateJsonSchema/JsonSchemaValue at module scope in
# _compat/v2.py, and pydantic re-exports a handful of aliases from it. Every
# consumer lives in OpenAPI schema generation, which this app never runs.
# Warning subclasses must stay Exception subclasses so `warnings.warn`
# keeps working if it is ever reached.

def install_json_schema_shim() -> None:
    if "pydantic.json_schema" in sys.modules:
        return
    mod = _placeholder("pydantic.json_schema", base=Exception)
    mod.JsonSchemaValue = dict  # type: ignore[attr-defined]
    mod.JsonSchemaKeyT = str  # type: ignore[attr-defined]
    mod.JsonSchemaMode = str  # type: ignore[attr-defined]
    mod.DEFAULT_REF_TEMPLATE = "#/$defs/{model}"  # type: ignore[attr-defined]
    sys.modules["pydantic.json_schema"] = mod
    pkg = sys.modules.get("pydantic")
    if pkg is not None:
        pkg.json_schema = mod  # type: ignore[attr-defined]


# --- aiosignal -----------------------------------------------------------
# Only aiohttp.tracing imports it, and only to hand out Signal objects for
# trace callbacks this app never registers. Stubbing it drops `frozenlist`
# (a C extension) as well -- the single largest saving here.

def install_aiosignal_shim() -> None:
    _install("aiosignal")


def install_all() -> None:
    install_attr_shim()
    install_urllib_shim()
    install_openapi_shim()
    install_security_shim()
    install_pydantic_v1_shim()
    install_json_schema_shim()
    install_aiosignal_shim()

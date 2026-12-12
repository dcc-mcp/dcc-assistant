"""Read only the specified Windows process counters. No enumeration or UI access."""

import ctypes as C
import sys
from contextlib import ExitStack, contextmanager
from dataclasses import dataclass

from .inputs import InputError, identifier, process_id


@dataclass(frozen=True)
class Target:
    pid: int
    hwnd: int
    output_pid: int
    output_hwnd: int

    @classmethod
    def bind(cls, surface, pid, hwnd, output_pid=None, output_hwnd=None):
        if (output_pid is None) != (output_hwnd is None):
            raise InputError("Supply both output identifiers")
        if output_pid is None:
            output_pid, output_hwnd = pid, hwnd
        bits = C.sizeof(C.c_void_p) * 8
        target = cls(
            process_id(pid),
            identifier(hwnd, bits),
            process_id(output_pid),
            identifier(output_hwnd, bits),
        )
        if surface == "host" and target.output_pid != target.pid:
            raise InputError("Host output must belong to the host process")
        if surface == "panel" and target.output_hwnd == target.hwnd:
            raise InputError("Panel requires an independently bound child window")
        return target


class BindingLost(Exception):
    """No samples survive an unavailable, changed or mismatched target."""


_DWORD = C.c_uint32
_HANDLE = C.c_void_p
_FILETIME = C.c_uint32 * 2
_QUERY_LIMITED = 0x1000
_SYNCHRONIZE = 0x100000
_WAIT_TIMEOUT = 258
_GA_ROOT = 2


class _Memory(C.Structure):
    # PROCESS_MEMORY_COUNTERS_EX has two DWORDs followed by nine SIZE_Ts.
    _fields_ = [
        ("size", _DWORD),
        ("faults", _DWORD),
        ("peak", C.c_size_t),
        ("working_set", C.c_size_t),
        ("quotas", C.c_size_t * 4),
        ("pagefile", C.c_size_t),
        ("peak_pagefile", C.c_size_t),
        ("private", C.c_size_t),
    ]


def _function(function, result, *args):
    function.restype = result
    function.argtypes = args
    return function


class WindowsProcess:
    """Keep Win32 handles private and pin both process lifetimes during sampling."""

    def __init__(self):
        if sys.platform != "win32":
            raise OSError("Windows required")
        kernel = C.WinDLL("kernel32.dll")
        user = C.WinDLL("user32.dll")
        self._owner = _function(
            user.GetWindowThreadProcessId, _DWORD, _HANDLE, C.POINTER(_DWORD)
        )
        self._ancestor = _function(user.GetAncestor, _HANDLE, _HANDLE, _DWORD)
        self._open = _function(kernel.OpenProcess, _HANDLE, _DWORD, C.c_int, _DWORD)
        self._close = _function(kernel.CloseHandle, C.c_int, _HANDLE)
        self._wait = _function(kernel.WaitForSingleObject, _DWORD, _HANDLE, _DWORD)
        self._times = _function(
            kernel.GetProcessTimes, C.c_int, _HANDLE, *([C.POINTER(_FILETIME)] * 4)
        )
        self._memory = _function(
            kernel.K32GetProcessMemoryInfo, C.c_int, _HANDLE, C.POINTER(_Memory), _DWORD
        )

    def _thread(self, hwnd, pid, root):
        owner = _DWORD()
        thread = self._owner(hwnd, C.byref(owner))
        if not thread or owner.value != pid or self._ancestor(hwnd, _GA_ROOT) != root:
            raise BindingLost
        return thread

    def _threads(self, target):
        root = self._thread(target.hwnd, target.pid, target.hwnd)
        output = self._thread(target.output_hwnd, target.output_pid, target.hwnd)
        return root, output

    def _counters(self, handle):
        created, exited, kernel, user = (_FILETIME() for _ in range(4))
        if not self._times(
            handle, C.byref(created), C.byref(exited), C.byref(kernel), C.byref(user)
        ):
            raise OSError
        memory = _Memory(C.sizeof(_Memory))
        if not self._memory(handle, C.byref(memory), memory.size):
            raise OSError
        ticks = sum((value[1] << 32) | value[0] for value in (kernel, user))
        return ticks * 100, memory.working_set, memory.private

    @contextmanager
    def bind(self, target):
        threads = self._threads(target)
        with ExitStack() as stack:
            handles = {}
            for pid in dict.fromkeys((target.pid, target.output_pid)):
                handle = self._open(_QUERY_LIMITED | _SYNCHRONIZE, False, pid)
                if not handle:
                    raise OSError
                stack.callback(self._close, handle)
                handles[pid] = handle

            def verify():
                if self._threads(target) != threads or any(
                    self._wait(handle, 0) != _WAIT_TIMEOUT
                    for handle in handles.values()
                ):
                    raise BindingLost

            def read():
                verify()
                counters = self._counters(handles[target.output_pid])
                verify()
                return counters

            verify()
            yield read
            verify()

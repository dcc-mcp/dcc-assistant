"""Exercise the native adapter against fake DLLs only, on any platform."""

import ctypes
import unittest
from unittest.mock import Mock, patch

from tools.performance import windows_process as win


class WindowsProcessTests(unittest.TestCase):
    def setUp(self):
        self.target = win.Target.bind("panel", 17, 0xA0, 29, 0xA1)
        self.owners = {0xA0: (17, 101), 0xA1: (29, 102)}
        self.kernel, self.user = Mock(), Mock()
        self.user.GetWindowThreadProcessId.side_effect = self.owner
        self.user.GetAncestor.return_value = 0xA0
        self.kernel.OpenProcess.side_effect = lambda access, inherit, pid: pid + 100
        self.kernel.WaitForSingleObject.return_value = 258
        self.kernel.GetProcessTimes.side_effect = self.times
        self.kernel.K32GetProcessMemoryInfo.side_effect = self.memory
        libraries = {"kernel32.dll": self.kernel, "user32.dll": self.user}
        with patch.object(win.sys, "platform", "win32"), patch.object(
            ctypes, "WinDLL", create=True, side_effect=libraries.__getitem__
        ):
            self.probe = win.WindowsProcess()

    def owner(self, hwnd, pid):
        pid._obj.value, thread = self.owners[hwnd]
        return thread

    def times(self, handle, created, exited, kernel, user):
        self.assertEqual(handle, 129)
        kernel._obj[:] = (3, 2)
        user._obj[:] = (8, 1)
        return 1

    def memory(self, handle, counters, size):
        self.assertEqual(handle, 129)
        self.assertEqual(size, 8 + 9 * ctypes.sizeof(ctypes.c_size_t))
        self.assertEqual(counters._obj.size, size)
        counters._obj.working_set = 1234
        counters._obj.private = 5678
        return 1

    def test_limited_rights_and_exact_output_process(self):
        with self.probe.bind(self.target) as read:
            self.assertEqual(read(), (((3 << 32) + 11) * 100, 1234, 5678))
        self.assertEqual(
            [args for args, _ in self.kernel.OpenProcess.call_args_list],
            [(0x101000, False, 17), (0x101000, False, 29)],
        )
        self.assertEqual(
            [args for args, _ in self.kernel.CloseHandle.call_args_list],
            [(129,), (117,)],
        )
        for args, _ in self.user.GetAncestor.call_args_list:
            self.assertIn(args[0], self.owners)
            self.assertEqual(args[1], 2)
        for args, _ in self.kernel.WaitForSingleObject.call_args_list:
            self.assertEqual(args[1], 0)
        self.assertIs(self.user.GetAncestor.restype, ctypes.c_void_p)
        self.assertIs(self.kernel.OpenProcess.restype, ctypes.c_void_p)

    def test_host_process_handle_is_opened_once(self):
        with self.probe.bind(win.Target.bind("host", 17, 0xA0)):
            pass
        self.kernel.OpenProcess.assert_called_once_with(0x101000, False, 17)
        self.kernel.CloseHandle.assert_called_once_with(117)

    def test_no_open_before_window_and_root_match(self):
        for pid, thread, root in ((30, 102, 160), (29, 0, 160), (29, 102, 161)):
            self.owners[0xA1] = (pid, thread)
            self.user.GetAncestor.side_effect = lambda hwnd, flag, root=root: (
                root if hwnd == 0xA1 else 0xA0
            )
            with self.assertRaises(win.BindingLost), self.probe.bind(self.target):
                self.fail("Unbound window")
        self.kernel.OpenProcess.assert_not_called()

    def test_exit_or_wait_failure_never_reopens_reused_pid(self):
        for result in (0, 0xFFFFFFFF):
            self.kernel.WaitForSingleObject.return_value = 258
            with self.assertRaises(win.BindingLost), self.probe.bind(
                self.target
            ) as read:
                self.kernel.WaitForSingleObject.return_value = result
                read()
        self.kernel.GetProcessTimes.assert_not_called()
        self.assertEqual(self.kernel.CloseHandle.call_count, 4)
        self.assertEqual(self.kernel.OpenProcess.call_count, 4)

    def test_owner_or_thread_change_during_read_discards_result(self):
        for hwnd, new_owner in ((160, (19, 101)), (161, (29, 103)), (161, (17, 101))):

            def change(*args, hwnd=hwnd, new_owner=new_owner):
                self.owners[hwnd] = new_owner
                return self.memory(*args)

            self.kernel.K32GetProcessMemoryInfo.side_effect = change
            original = self.owners[hwnd]
            with self.assertRaises(win.BindingLost), self.probe.bind(
                self.target
            ) as read:
                read()
            self.owners[hwnd] = original
        self.assertEqual(self.kernel.CloseHandle.call_count, 6)

    def test_partial_open_or_counter_failure_always_releases_handles(self):
        self.kernel.OpenProcess.side_effect = [117, None, 117, 129]
        with self.assertRaises(OSError), self.probe.bind(self.target):
            self.fail("Missing process")
        self.kernel.CloseHandle.assert_called_once_with(117)
        self.kernel.GetProcessTimes.side_effect = None
        self.kernel.GetProcessTimes.return_value = 0
        with self.assertRaises(OSError), self.probe.bind(self.target) as read:
            read()
        self.assertEqual(self.kernel.CloseHandle.call_count, 3)
        self.kernel.K32GetProcessMemoryInfo.assert_not_called()

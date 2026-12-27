//! Ties model processes to the life of this process.

use std::os::windows::io::RawHandle;
use std::sync::OnceLock;

use windows_sys::Win32::Foundation::{CloseHandle, HANDLE};
use windows_sys::Win32::System::JobObjects::{
    AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
    SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
    JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
};

/// Makes Windows end the child as soon as this process is gone, however it ended: a normal
/// exit, a crash, or Task Manager. Returns false when Windows refuses; the child still runs
/// and then has to be stopped explicitly.
pub fn end_with_this_process(child: RawHandle) -> bool {
    static JOB: OnceLock<Option<usize>> = OnceLock::new();
    // The job handle is never closed here. Windows closes it when this process ends, and
    // closing the last handle ends every process in the job.
    match JOB.get_or_init(create_job) {
        // SAFETY: `job` is a live job handle; an invalid `child` only makes the call fail.
        Some(job) => unsafe { AssignProcessToJobObject(*job as HANDLE, child as HANDLE) != 0 },
        None => false,
    }
}

fn create_job() -> Option<usize> {
    // SAFETY: null arguments ask for an unnamed job whose handle children do not inherit;
    // `limits` is a plain C struct for which zero means "no limit", passed with its own size.
    unsafe {
        let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
        if job.is_null() {
            return None;
        }
        let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        let set = SetInformationJobObject(
            job,
            JobObjectExtendedLimitInformation,
            std::ptr::from_ref(&limits).cast(),
            std::mem::size_of_val(&limits) as u32,
        );
        if set == 0 {
            CloseHandle(job);
            return None;
        }
        Some(job as usize)
    }
}
